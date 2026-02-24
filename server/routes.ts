import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "node:http";
import session from "express-session";
import multer from "multer";
import { randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { storage } from "./storage";
import { sendPasswordResetEmail } from "./email";
import * as fs from "fs";
import * as path from "path";
import express from "express";

const UPLOADS_DIR = path.resolve(process.cwd(), "uploads");

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const uniqueSuffix = Date.now() + "-" + randomBytes(8).toString("hex");
      const ext = path.extname(file.originalname);
      cb(null, uniqueSuffix + ext);
    },
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/") || file.mimetype.startsWith("video/") || file.mimetype.startsWith("application/")) {
      cb(null, true);
    } else {
      cb(new Error("File type not allowed"));
    }
  },
});

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  const hashBuffer = Buffer.from(hash, "hex");
  const derivedKey = scryptSync(password, salt, 64);
  return timingSafeEqual(hashBuffer, derivedKey);
}

function generateShareCode(): string {
  return randomBytes(6).toString("base64url");
}

declare module "express-session" {
  interface SessionData {
    userId?: string;
  }
}

function requireAuth(req: Request, res: Response, next: Function) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Not authenticated" });
  }
  next();
}

async function requireAdmin(req: Request, res: Response, next: Function) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Not authenticated" });
  }
  const user = await storage.getUser(req.session.userId);
  if (!user || !user.isAdmin) {
    return res.status(403).json({ message: "Admin access required" });
  }
  next();
}

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: Function) => {
    const key = (req.ip || req.socket.remoteAddress || "unknown") + req.path;
    const now = Date.now();
    const entry = rateLimitMap.get(key);
    if (!entry || now > entry.resetAt) {
      rateLimitMap.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count++;
    if (entry.count > maxRequests) {
      return res.status(429).json({ message: "Too many requests. Please try again later." });
    }
    next();
  };
}

function getClientIp(req: Request): string {
  return (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.ip || req.socket.remoteAddress || "unknown";
}

function envBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw == null) return fallback;
  return raw === "1" || raw.toLowerCase() === "true";
}

export async function registerRoutes(app: Express): Promise<Server> {
  const isProduction = process.env.NODE_ENV === "production";
  const sessionCookieSecure = envBool("SESSION_COOKIE_SECURE", isProduction);
  const sessionSecret = process.env.SESSION_SECRET || "dev-secret-change-me";
  const sessionCookieSameSiteRaw = (process.env.SESSION_COOKIE_SAMESITE || "lax").toLowerCase();
  const sessionCookieSameSite = (
    sessionCookieSameSiteRaw === "lax" ||
    sessionCookieSameSiteRaw === "strict" ||
    sessionCookieSameSiteRaw === "none"
      ? sessionCookieSameSiteRaw
      : "lax"
  ) as
    | "lax"
    | "strict"
    | "none";

  if (isProduction && sessionSecret === "dev-secret-change-me") {
    throw new Error("SESSION_SECRET must be set in production");
  }

  app.use(
    session({
      secret: sessionSecret,
      proxy: isProduction,
      resave: false,
      saveUninitialized: false,
      name: process.env.SESSION_COOKIE_NAME || "connect.sid",
      cookie: {
        secure: sessionCookieSecure ? "auto" : false,
        httpOnly: true,
        maxAge: 7 * 24 * 60 * 60 * 1000,
        sameSite: sessionCookieSameSite,
      },
    })
  );

  // ==================== AUTH ROUTES ====================

  app.post("/api/auth/register", rateLimit(5, 60000), async (req: Request, res: Response) => {
    try {
      const { username, email, password } = req.body;

      if (!username || !email || !password) {
        return res
          .status(400)
          .json({ message: "Username, email, and password are required" });
      }

      if (password.length < 6) {
        return res
          .status(400)
          .json({ message: "Password must be at least 6 characters" });
      }

      const existingUser = await storage.getUserByUsername(username);
      if (existingUser) {
        return res.status(400).json({ message: "Username already taken" });
      }

      const existingEmail = await storage.getUserByEmail(email);
      if (existingEmail) {
        return res.status(400).json({ message: "Email already registered" });
      }

      const hashedPassword = hashPassword(password);
      const user = await storage.createUser({
        username,
        email,
        password: hashedPassword,
      });

      req.session.userId = user.id;
      
      await storage.createAuditLog({
        userId: user.id,
        action: "user_register",
        ip: getClientIp(req),
        userAgent: req.headers["user-agent"],
      });

      return res.json({
        id: user.id,
        username: user.username,
        email: user.email,
        isAdmin: user.isAdmin,
      });
    } catch (error) {
      console.error("Register error:", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  });

  app.post("/api/auth/login", rateLimit(10, 60000), async (req: Request, res: Response) => {
    try {
      const { username, password } = req.body;

      if (!username || !password) {
        return res
          .status(400)
          .json({ message: "Username and password are required" });
      }

      const user = await storage.getUserByUsername(username);
      if (!user || !verifyPassword(password, user.password)) {
        return res.status(401).json({ message: "Invalid credentials" });
      }

      if (user.isBlocked) {
        return res.status(403).json({ message: "Your account has been blocked. Please contact support." });
      }

      req.session.userId = user.id;

      await storage.createAuditLog({
        userId: user.id,
        action: "user_login",
        ip: getClientIp(req),
        userAgent: req.headers["user-agent"],
      });

      return res.json({
        id: user.id,
        username: user.username,
        email: user.email,
        isAdmin: user.isAdmin,
      });
    } catch (error) {
      console.error("Login error:", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  });

  app.post("/api/auth/logout", (req: Request, res: Response) => {
    req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({ message: "Failed to logout" });
      }
      res.clearCookie("connect.sid");
      return res.json({ message: "Logged out" });
    });
  });

  app.get("/api/auth/me", async (req: Request, res: Response) => {
    if (!req.session.userId) {
      return res.status(401).json({ message: "Not authenticated" });
    }

    const user = await storage.getUser(req.session.userId);
    if (!user) {
      return res.status(401).json({ message: "User not found" });
    }

    if (user.isBlocked) {
      req.session.destroy(() => {});
      return res.status(403).json({ message: "Your account has been blocked." });
    }

    const storageUsed = await storage.getStorageUsedByUser(user.id);
    const imageCount = await storage.getImageCountByUser(user.id);

    return res.json({
      id: user.id,
      username: user.username,
      email: user.email,
      isAdmin: user.isAdmin,
      storageLimit: user.storageLimit,
      uploadLimit: user.uploadLimit,
      planTier: user.planTier,
      storageUsed,
      imageCount,
    });
  });

  app.post("/api/auth/forgot-password", rateLimit(3, 60000), async (req: Request, res: Response) => {
    try {
      const { email } = req.body;
      if (!email) {
        return res.status(400).json({ message: "Email is required" });
      }

      const user = await storage.getUserByEmail(email);
      if (user) {
        const token = randomBytes(32).toString("hex");
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
        await storage.createPasswordResetToken(user.id, token, expiresAt);

        const resetLink = `https://${req.get("host")}/reset-password/${token}`;
        await sendPasswordResetEmail(user.email, resetLink, user.username);

        await storage.createAuditLog({
          userId: user.id,
          action: "password_reset_requested",
          ip: getClientIp(req),
          userAgent: req.headers["user-agent"],
        });
      }

      return res.json({
        message: "If an account with that email exists, a reset link has been sent.",
      });
    } catch (error) {
      console.error("Forgot password error:", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  });

  app.post("/api/auth/reset-password", rateLimit(5, 60000), async (req: Request, res: Response) => {
    try {
      const { token, newPassword } = req.body;
      if (!token || !newPassword) {
        return res.status(400).json({ message: "Token and new password are required" });
      }

      if (newPassword.length < 6) {
        return res.status(400).json({ message: "Password must be at least 6 characters" });
      }

      const resetToken = await storage.getPasswordResetToken(token);
      if (!resetToken) {
        return res.status(400).json({ message: "Invalid or expired reset token" });
      }

      if (resetToken.used) {
        return res.status(400).json({ message: "This reset token has already been used" });
      }

      if (new Date(resetToken.expiresAt) < new Date()) {
        return res.status(400).json({ message: "This reset token has expired" });
      }

      const hashedPassword = hashPassword(newPassword);
      await storage.updateUserPassword(resetToken.userId, hashedPassword);
      await storage.markTokenUsed(resetToken.id);

      await storage.createAuditLog({
        userId: resetToken.userId,
        action: "password_reset_completed",
        ip: getClientIp(req),
        userAgent: req.headers["user-agent"],
      });

      return res.json({ message: "Password has been reset successfully" });
    } catch (error) {
      console.error("Reset password error:", error);
      return res.status(500).json({ message: "Internal server error" });
    }
  });

  // ==================== IMAGE ROUTES ====================

  app.post(
    "/api/images/upload",
    requireAuth,
    upload.single("image"),
    async (req: Request, res: Response) => {
      try {
        const file = req.file;
        if (!file) {
          return res.status(400).json({ message: "No file provided" });
        }

        const user = await storage.getUser(req.session.userId!);
        if (!user) {
          return res.status(401).json({ message: "User not found" });
        }

        if (file.size > user.uploadLimit) {
          fs.unlinkSync(file.path);
          return res.status(400).json({ message: `File exceeds your upload limit of ${Math.round(user.uploadLimit / (1024 * 1024))}MB` });
        }

        const storageUsed = await storage.getStorageUsedByUser(user.id);
        if (storageUsed + file.size > user.storageLimit) {
          fs.unlinkSync(file.path);
          return res.status(400).json({ message: "Storage limit exceeded. Upgrade your plan for more space." });
        }

        const shareCode = generateShareCode();
        const image = await storage.createImage({
          userId: req.session.userId!,
          filename: file.filename,
          originalName: file.originalname,
          shareCode,
          mimeType: file.mimetype,
          size: file.size,
        });

        await storage.createAuditLog({
          imageId: image.id,
          userId: req.session.userId,
          action: "image_upload",
          ip: getClientIp(req),
          userAgent: req.headers["user-agent"],
          details: `Uploaded ${file.originalname} (${file.size} bytes)`,
        });

        return res.json(image);
      } catch (error) {
        console.error("Upload error:", error);
        return res.status(500).json({ message: "Failed to upload file" });
      }
    }
  );

  app.get(
    "/api/images",
    requireAuth,
    async (req: Request, res: Response) => {
      try {
        const userImages = await storage.getImagesByUser(req.session.userId!);
        return res.json(userImages);
      } catch (error) {
        console.error("Get images error:", error);
        return res.status(500).json({ message: "Failed to load images" });
      }
    }
  );

  app.get("/api/images/:id", requireAuth, async (req: Request, res: Response) => {
    try {
      const image = await storage.getImageById(req.params.id);
      if (!image || image.userId !== req.session.userId) {
        return res.status(404).json({ message: "Image not found" });
      }
      return res.json(image);
    } catch (error) {
      return res.status(500).json({ message: "Failed to load image" });
    }
  });

  app.put("/api/images/:id/settings", requireAuth, async (req: Request, res: Response) => {
    try {
      const image = await storage.getImageById(req.params.id);
      if (!image || image.userId !== req.session.userId) {
        return res.status(404).json({ message: "Image not found" });
      }

      const { privacy, allowDownload, linkPassword, expiresAt, viewLimit } = req.body;
      const updateData: any = {};

      if (privacy !== undefined && ["public", "unlisted", "private"].includes(privacy)) {
        updateData.privacy = privacy;
      }
      if (allowDownload !== undefined) {
        updateData.allowDownload = !!allowDownload;
      }
      if (linkPassword !== undefined) {
        updateData.linkPassword = linkPassword ? hashPassword(linkPassword) : null;
      }
      if (expiresAt !== undefined) {
        updateData.expiresAt = expiresAt ? new Date(expiresAt) : null;
      }
      if (viewLimit !== undefined) {
        updateData.viewLimit = viewLimit ? parseInt(viewLimit) : null;
      }

      const updated = await storage.updateImage(image.id, updateData);

      await storage.createAuditLog({
        imageId: image.id,
        userId: req.session.userId,
        action: "image_settings_update",
        ip: getClientIp(req),
        details: JSON.stringify(req.body),
      });

      return res.json(updated);
    } catch (error) {
      console.error("Update image settings error:", error);
      return res.status(500).json({ message: "Failed to update settings" });
    }
  });

  app.post("/api/images/:id/revoke", requireAuth, async (req: Request, res: Response) => {
    try {
      const image = await storage.getImageById(req.params.id);
      if (!image || image.userId !== req.session.userId) {
        return res.status(404).json({ message: "Image not found" });
      }

      const updated = await storage.updateImage(image.id, { isRevoked: true });

      await storage.createAuditLog({
        imageId: image.id,
        userId: req.session.userId,
        action: "link_revoked",
        ip: getClientIp(req),
      });

      return res.json(updated);
    } catch (error) {
      return res.status(500).json({ message: "Failed to revoke link" });
    }
  });

  app.post("/api/images/:id/regenerate-link", requireAuth, async (req: Request, res: Response) => {
    try {
      const image = await storage.getImageById(req.params.id);
      if (!image || image.userId !== req.session.userId) {
        return res.status(404).json({ message: "Image not found" });
      }

      const newShareCode = generateShareCode();
      const updated = await storage.updateImage(image.id, {
        shareCode: newShareCode,
        isRevoked: false,
        viewCount: 0,
      });

      await storage.createAuditLog({
        imageId: image.id,
        userId: req.session.userId,
        action: "link_regenerated",
        ip: getClientIp(req),
      });

      return res.json(updated);
    } catch (error) {
      return res.status(500).json({ message: "Failed to regenerate link" });
    }
  });

  app.get("/api/images/:id/audit-logs", requireAuth, async (req: Request, res: Response) => {
    try {
      const image = await storage.getImageById(req.params.id);
      if (!image || image.userId !== req.session.userId) {
        return res.status(404).json({ message: "Image not found" });
      }

      const logs = await storage.getAuditLogsByImage(image.id);
      return res.json(logs);
    } catch (error) {
      return res.status(500).json({ message: "Failed to load audit logs" });
    }
  });

  app.delete(
    "/api/images/:id",
    requireAuth,
    async (req: Request, res: Response) => {
      try {
        const image = await storage.getImageById(req.params.id);
        if (!image || image.userId !== req.session.userId) {
          return res.status(404).json({ message: "Image not found" });
        }

        const filePath = path.join(UPLOADS_DIR, image.filename);
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }

        await storage.deleteImage(req.params.id, req.session.userId!);
        return res.json({ message: "Image deleted" });
      } catch (error) {
        return res.status(500).json({ message: "Failed to delete image" });
      }
    }
  );

  // ==================== SHARE ROUTES ====================

  app.use("/uploads", (req, res, next) => {
    res.setHeader("Cache-Control", "public, max-age=31536000");
    next();
  }, express.static(UPLOADS_DIR));

  app.post("/api/share/:code/verify-password", rateLimit(10, 60000), async (req: Request, res: Response) => {
    try {
      const image = await storage.getImageByShareCode(req.params.code);
      if (!image) {
        return res.status(404).json({ message: "Not found" });
      }
      
      const { password } = req.body;
      if (!password || !image.linkPassword) {
        return res.status(400).json({ message: "Password required" });
      }

      if (!verifyPassword(password, image.linkPassword)) {
        return res.status(401).json({ message: "Incorrect password" });
      }

      await storage.updateImage(image.id, { viewCount: image.viewCount + 1 });

      await storage.createAuditLog({
        imageId: image.id,
        action: "image_unlocked",
        ip: getClientIp(req),
        userAgent: req.headers["user-agent"],
      });

      return res.json({
        verified: true,
        id: image.id,
        originalName: image.originalName,
        shareCode: image.shareCode,
        mimeType: image.mimeType,
        filename: image.filename,
        createdAt: image.createdAt,
        allowDownload: image.allowDownload,
        viewCount: image.viewCount + 1,
        viewLimit: image.viewLimit,
        expiresAt: image.expiresAt,
      });
    } catch (error) {
      return res.status(500).json({ message: "Verification failed" });
    }
  });

  app.get("/api/share/:code", rateLimit(60, 60000), async (req: Request, res: Response) => {
    try {
      const image = await storage.getImageByShareCode(req.params.code);
      if (!image) {
        return res.status(404).json({ message: "Image not found" });
      }

      if (image.isRevoked) {
        return res.status(410).json({ message: "This link has been revoked" });
      }

      if (image.privacy === "private") {
        return res.status(403).json({ message: "This file is private" });
      }

      if (image.expiresAt && new Date(image.expiresAt) < new Date()) {
        return res.status(410).json({ message: "This link has expired" });
      }

      if (image.viewLimit && image.viewCount >= image.viewLimit) {
        return res.status(410).json({ message: "This link has reached its view limit" });
      }

      const needsPassword = !!image.linkPassword;

      await storage.updateImage(image.id, { viewCount: image.viewCount + 1 });

      await storage.createAuditLog({
        imageId: image.id,
        action: "image_viewed",
        ip: getClientIp(req),
        userAgent: req.headers["user-agent"],
        userId: req.session?.userId || undefined,
      });

      const responseData: any = {
        id: image.id,
        originalName: image.originalName,
        shareCode: image.shareCode,
        mimeType: image.mimeType,
        createdAt: image.createdAt,
        allowDownload: image.allowDownload,
        needsPassword,
        viewCount: image.viewCount + 1,
        viewLimit: image.viewLimit,
        expiresAt: image.expiresAt,
      };

      if (!needsPassword) {
        responseData.filename = image.filename;
      }

      return res.json(responseData);
    } catch (error) {
      return res.status(500).json({ message: "Failed to load shared image" });
    }
  });

  app.get("/share/:code", rateLimit(30, 60000), async (req: Request, res: Response) => {
    try {
      const image = await storage.getImageByShareCode(req.params.code);
      if (!image) {
        return res.status(404).send(getNotFoundHTML());
      }

      if (image.isRevoked) {
        return res.status(410).send(getExpiredHTML("This link has been revoked by the owner."));
      }

      if (image.privacy === "private") {
        return res.status(403).send(getExpiredHTML("This file is private and cannot be accessed via link."));
      }

      if (image.expiresAt && new Date(image.expiresAt) < new Date()) {
        return res.status(410).send(getExpiredHTML("This link has expired."));
      }

      if (image.viewLimit && image.viewCount >= image.viewLimit) {
        return res.status(410).send(getExpiredHTML("This link has reached its maximum view limit."));
      }

      if (image.linkPassword) {
        return res.send(getPasswordPageHTML(image.shareCode));
      }

      const forwardedProto = req.header("x-forwarded-proto") || req.protocol || "https";
      const forwardedHost = req.header("x-forwarded-host") || req.get("host");
      const baseUrl = `${forwardedProto}://${forwardedHost}`;
      const imageUrl = `${baseUrl}/uploads/${image.filename}`;

      await storage.updateImage(image.id, { viewCount: image.viewCount + 1 });

      await storage.createAuditLog({
        imageId: image.id,
        action: "image_viewed_web",
        ip: getClientIp(req),
        userAgent: req.headers["user-agent"],
      });

      return res.send(getSharePageHTML(
        image.originalName,
        imageUrl,
        image.createdAt,
        image.allowDownload,
        image.viewCount + 1,
        image.viewLimit
      ));
    } catch (error) {
      return res.status(500).send("Error loading shared image");
    }
  });

  app.post("/share/:code/unlock", rateLimit(5, 60000), async (req: Request, res: Response) => {
    try {
      const image = await storage.getImageByShareCode(req.params.code);
      if (!image) {
        return res.status(404).send(getNotFoundHTML());
      }

      const { password } = req.body;
      if (!password || !image.linkPassword || !verifyPassword(password, image.linkPassword)) {
        return res.send(getPasswordPageHTML(image.shareCode, "Incorrect password. Please try again."));
      }

      const forwardedProto = req.header("x-forwarded-proto") || req.protocol || "https";
      const forwardedHost = req.header("x-forwarded-host") || req.get("host");
      const baseUrl = `${forwardedProto}://${forwardedHost}`;
      const imageUrl = `${baseUrl}/uploads/${image.filename}`;

      await storage.updateImage(image.id, { viewCount: image.viewCount + 1 });

      await storage.createAuditLog({
        imageId: image.id,
        action: "image_viewed_password",
        ip: getClientIp(req),
        userAgent: req.headers["user-agent"],
      });

      return res.send(getSharePageHTML(
        image.originalName,
        imageUrl,
        image.createdAt,
        image.allowDownload,
        image.viewCount + 1,
        image.viewLimit
      ));
    } catch (error) {
      return res.status(500).send("Error");
    }
  });

  // ==================== ADMIN ROUTES ====================

  app.get("/api/admin/stats", requireAdmin, async (req: Request, res: Response) => {
    try {
      const allUsers = await storage.getAllUsers();
      const allImages = await storage.getAllImages();
      const recentLogs = await storage.getAllAuditLogs(50);

      const totalStorage = allImages.reduce((sum, img) => sum + img.size, 0);
      const totalViews = allImages.reduce((sum, img) => sum + img.viewCount, 0);

      return res.json({
        totalUsers: allUsers.length,
        totalImages: allImages.length,
        totalStorage,
        totalViews,
        blockedUsers: allUsers.filter(u => u.isBlocked).length,
        adminUsers: allUsers.filter(u => u.isAdmin).length,
        recentLogs,
      });
    } catch (error) {
      return res.status(500).json({ message: "Failed to load stats" });
    }
  });

  app.get("/api/admin/users", requireAdmin, async (req: Request, res: Response) => {
    try {
      const allUsers = await storage.getAllUsers();
      const usersWithCounts = await Promise.all(
        allUsers.map(async (u) => {
          const imageCount = await storage.getImageCountByUser(u.id);
          const storageUsed = await storage.getStorageUsedByUser(u.id);
          return {
            id: u.id,
            username: u.username,
            email: u.email,
            isAdmin: u.isAdmin,
            isBlocked: u.isBlocked,
            createdAt: u.createdAt,
            imageCount,
            storageUsed,
            storageLimit: u.storageLimit,
            uploadLimit: u.uploadLimit,
            planTier: u.planTier,
          };
        })
      );
      return res.json(usersWithCounts);
    } catch (error) {
      console.error("Admin get users error:", error);
      return res.status(500).json({ message: "Failed to load users" });
    }
  });

  app.post("/api/admin/users", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { username, email, password, isAdmin } = req.body;

      if (!username || !email || !password) {
        return res.status(400).json({ message: "Username, email, and password are required" });
      }

      if (password.length < 6) {
        return res.status(400).json({ message: "Password must be at least 6 characters" });
      }

      const existingUser = await storage.getUserByUsername(username);
      if (existingUser) {
        return res.status(400).json({ message: "Username already taken" });
      }

      const existingEmail = await storage.getUserByEmail(email);
      if (existingEmail) {
        return res.status(400).json({ message: "Email already registered" });
      }

      const hashedPassword = hashPassword(password);
      const user = await storage.createUser({
        username,
        email,
        password: hashedPassword,
      });

      if (isAdmin) {
        await storage.updateUser(user.id, { isAdmin: true });
      }

      await storage.createAuditLog({
        userId: req.session.userId,
        action: "admin_create_user",
        ip: getClientIp(req),
        details: `Created user ${username}`,
      });

      return res.json({
        id: user.id,
        username: user.username,
        email: user.email,
        isAdmin: isAdmin || false,
        isBlocked: false,
      });
    } catch (error) {
      console.error("Admin create user error:", error);
      return res.status(500).json({ message: "Failed to create user" });
    }
  });

  app.put("/api/admin/users/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { username, email, storageLimit, uploadLimit, planTier } = req.body;
      const targetUser = await storage.getUser(req.params.id);
      if (!targetUser) {
        return res.status(404).json({ message: "User not found" });
      }

      if (username && username !== targetUser.username) {
        const existing = await storage.getUserByUsername(username);
        if (existing) {
          return res.status(400).json({ message: "Username already taken" });
        }
      }

      if (email && email !== targetUser.email) {
        const existing = await storage.getUserByEmail(email);
        if (existing) {
          return res.status(400).json({ message: "Email already registered" });
        }
      }

      const updateData: any = {};
      if (username) updateData.username = username;
      if (email) updateData.email = email;
      if (storageLimit !== undefined) updateData.storageLimit = parseInt(storageLimit);
      if (uploadLimit !== undefined) updateData.uploadLimit = parseInt(uploadLimit);
      if (planTier) updateData.planTier = planTier;

      const updated = await storage.updateUser(req.params.id, updateData);

      await storage.createAuditLog({
        userId: req.session.userId,
        action: "admin_update_user",
        ip: getClientIp(req),
        details: `Updated user ${targetUser.username}: ${JSON.stringify(updateData)}`,
      });

      return res.json({
        id: updated!.id,
        username: updated!.username,
        email: updated!.email,
        isAdmin: updated!.isAdmin,
        isBlocked: updated!.isBlocked,
        storageLimit: updated!.storageLimit,
        uploadLimit: updated!.uploadLimit,
        planTier: updated!.planTier,
      });
    } catch (error) {
      console.error("Admin update user error:", error);
      return res.status(500).json({ message: "Failed to update user" });
    }
  });

  app.delete("/api/admin/users/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const targetUser = await storage.getUser(req.params.id);
      if (!targetUser) {
        return res.status(404).json({ message: "User not found" });
      }

      if (targetUser.id === req.session.userId) {
        return res.status(400).json({ message: "You cannot delete your own account" });
      }

      if (targetUser.isAdmin) {
        return res.status(400).json({ message: "Cannot delete another admin user" });
      }

      const userImages = await storage.getImagesByUser(targetUser.id);
      for (const img of userImages) {
        const filePath = path.join(UPLOADS_DIR, img.filename);
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      }

      await storage.deleteUser(targetUser.id);

      await storage.createAuditLog({
        userId: req.session.userId,
        action: "admin_delete_user",
        ip: getClientIp(req),
        details: `Deleted user ${targetUser.username}`,
      });

      return res.json({ message: "User deleted" });
    } catch (error) {
      console.error("Admin delete user error:", error);
      return res.status(500).json({ message: "Failed to delete user" });
    }
  });

  app.post("/api/admin/users/:id/block", requireAdmin, async (req: Request, res: Response) => {
    try {
      const targetUser = await storage.getUser(req.params.id);
      if (!targetUser) {
        return res.status(404).json({ message: "User not found" });
      }

      if (targetUser.id === req.session.userId) {
        return res.status(400).json({ message: "You cannot block yourself" });
      }

      if (targetUser.isAdmin) {
        return res.status(400).json({ message: "Cannot block another admin" });
      }

      const updated = await storage.updateUser(req.params.id, { isBlocked: true });

      await storage.createAuditLog({
        userId: req.session.userId,
        action: "admin_block_user",
        ip: getClientIp(req),
        details: `Blocked user ${targetUser.username}`,
      });

      return res.json({
        id: updated!.id,
        username: updated!.username,
        email: updated!.email,
        isAdmin: updated!.isAdmin,
        isBlocked: updated!.isBlocked,
      });
    } catch (error) {
      return res.status(500).json({ message: "Failed to block user" });
    }
  });

  app.post("/api/admin/users/:id/unblock", requireAdmin, async (req: Request, res: Response) => {
    try {
      const targetUser = await storage.getUser(req.params.id);
      if (!targetUser) {
        return res.status(404).json({ message: "User not found" });
      }

      const updated = await storage.updateUser(req.params.id, { isBlocked: false });

      await storage.createAuditLog({
        userId: req.session.userId,
        action: "admin_unblock_user",
        ip: getClientIp(req),
        details: `Unblocked user ${targetUser.username}`,
      });

      return res.json({
        id: updated!.id,
        username: updated!.username,
        email: updated!.email,
        isAdmin: updated!.isAdmin,
        isBlocked: updated!.isBlocked,
      });
    } catch (error) {
      return res.status(500).json({ message: "Failed to unblock user" });
    }
  });

  app.get("/api/admin/audit-logs", requireAdmin, async (req: Request, res: Response) => {
    try {
      const limit = parseInt(req.query.limit as string) || 100;
      const logs = await storage.getAllAuditLogs(limit);
      return res.json(logs);
    } catch (error) {
      return res.status(500).json({ message: "Failed to load audit logs" });
    }
  });

  app.get("/api/admin/images", requireAdmin, async (req: Request, res: Response) => {
    try {
      const allImages = await storage.getAllImages();
      return res.json(allImages);
    } catch (error) {
      return res.status(500).json({ message: "Failed to load images" });
    }
  });

  app.delete("/api/admin/images/:id", requireAdmin, async (req: Request, res: Response) => {
    try {
      const image = await storage.getImageById(req.params.id);
      if (!image) {
        return res.status(404).json({ message: "Image not found" });
      }

      const filePath = path.join(UPLOADS_DIR, image.filename);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }

      await storage.deleteImage(image.id, image.userId);

      await storage.createAuditLog({
        userId: req.session.userId,
        action: "admin_delete_image",
        ip: getClientIp(req),
        details: `Deleted image ${image.originalName} from user ${image.userId}`,
      });

      return res.json({ message: "Image deleted" });
    } catch (error) {
      return res.status(500).json({ message: "Failed to delete image" });
    }
  });

  // ==================== APP SETTINGS ROUTES ====================

  app.get("/api/admin/settings", requireAdmin, async (req: Request, res: Response) => {
    try {
      const settings = await storage.getAllAppSettings();
      return res.json(settings);
    } catch (error) {
      return res.status(500).json({ message: "Failed to load settings" });
    }
  });

  app.put("/api/admin/settings", requireAdmin, async (req: Request, res: Response) => {
    try {
      const { settings } = req.body;
      if (!settings || typeof settings !== "object") {
        return res.status(400).json({ message: "Settings object is required" });
      }

      const validKeys = ["primaryColor", "accentColor", "fontFamily", "logoUrl", "appName"];
      for (const [key, value] of Object.entries(settings)) {
        if (!validKeys.includes(key)) {
          return res.status(400).json({ message: `Invalid setting key: ${key}` });
        }
        await storage.setAppSetting(key, value as string);
      }

      return res.json({ message: "Settings updated successfully" });
    } catch (error) {
      return res.status(500).json({ message: "Failed to update settings" });
    }
  });

  app.get("/api/settings/branding", async (req: Request, res: Response) => {
    try {
      const settings = await storage.getAllAppSettings();
      return res.json(settings);
    } catch (error) {
      return res.status(500).json({ message: "Failed to load branding settings" });
    }
  });

  // ==================== USER PROFILE ROUTES ====================

  app.get("/api/user/storage", requireAuth, async (req: Request, res: Response) => {
    try {
      const user = await storage.getUser(req.session.userId!);
      if (!user) return res.status(404).json({ message: "User not found" });
      const storageUsed = await storage.getStorageUsedByUser(user.id);
      const imageCount = await storage.getImageCountByUser(user.id);
      return res.json({
        storageUsed,
        storageLimit: user.storageLimit,
        uploadLimit: user.uploadLimit,
        planTier: user.planTier,
        imageCount,
      });
    } catch (error) {
      return res.status(500).json({ message: "Failed to load storage info" });
    }
  });

  app.put("/api/user/profile", requireAuth, async (req: Request, res: Response) => {
    try {
      const { username, email } = req.body;
      const user = await storage.getUser(req.session.userId!);
      if (!user) return res.status(404).json({ message: "User not found" });

      const updateData: any = {};
      if (username && username !== user.username) {
        const existing = await storage.getUserByUsername(username);
        if (existing) return res.status(400).json({ message: "Username already taken" });
        updateData.username = username;
      }
      if (email && email !== user.email) {
        const existing = await storage.getUserByEmail(email);
        if (existing) return res.status(400).json({ message: "Email already registered" });
        updateData.email = email;
      }

      if (Object.keys(updateData).length === 0) {
        return res.json({ id: user.id, username: user.username, email: user.email, isAdmin: user.isAdmin });
      }

      const updated = await storage.updateUser(user.id, updateData);
      return res.json({
        id: updated!.id,
        username: updated!.username,
        email: updated!.email,
        isAdmin: updated!.isAdmin,
      });
    } catch (error) {
      return res.status(500).json({ message: "Failed to update profile" });
    }
  });

  app.put("/api/user/change-password", requireAuth, async (req: Request, res: Response) => {
    try {
      const { currentPassword, newPassword } = req.body;
      if (!currentPassword || !newPassword) {
        return res.status(400).json({ message: "Current and new password are required" });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ message: "New password must be at least 6 characters" });
      }
      const user = await storage.getUser(req.session.userId!);
      if (!user) return res.status(404).json({ message: "User not found" });

      if (!verifyPassword(currentPassword, user.password)) {
        return res.status(401).json({ message: "Current password is incorrect" });
      }

      const hashed = hashPassword(newPassword);
      await storage.updateUser(user.id, { password: hashed } as any);

      return res.json({ message: "Password changed successfully" });
    } catch (error) {
      return res.status(500).json({ message: "Failed to change password" });
    }
  });

  // ==================== SUBSCRIPTION ROUTES ====================

  app.get("/api/plans", async (req: Request, res: Response) => {
    const plans = [
      {
        id: "free",
        name: "Free",
        price: 0,
        priceLabel: "Free",
        features: [
          "500 MB storage",
          "10 MB per upload",
          "Basic sharing (public links)",
          "Standard support",
        ],
        storageLimit: 500 * 1024 * 1024,
        uploadLimit: 10 * 1024 * 1024,
        current: true,
      },
      {
        id: "pro",
        name: "Pro",
        price: 999,
        priceLabel: "$9.99/mo",
        features: [
          "10 GB storage",
          "100 MB per upload",
          "Privacy controls & password protection",
          "Expiring links & view limits",
          "Priority support",
        ],
        storageLimit: 10 * 1024 * 1024 * 1024,
        uploadLimit: 100 * 1024 * 1024,
        current: false,
        stripePriceId: "price_pro_monthly",
      },
      {
        id: "enterprise",
        name: "Enterprise",
        price: 2999,
        priceLabel: "$29.99/mo",
        features: [
          "100 GB storage",
          "500 MB per upload",
          "All privacy & security features",
          "Audit logs & analytics",
          "Custom branding",
          "Dedicated support",
        ],
        storageLimit: 100 * 1024 * 1024 * 1024,
        uploadLimit: 500 * 1024 * 1024,
        current: false,
        stripePriceId: "price_enterprise_monthly",
      },
    ];

    if (req.session?.userId) {
      const user = await storage.getUser(req.session.userId);
      if (user) {
        plans.forEach((p) => {
          p.current = p.id === (user.planTier || "free");
        });
      }
    }

    return res.json(plans);
  });

  app.post("/api/subscribe", requireAuth, async (req: Request, res: Response) => {
    const { planId } = req.body;
    if (!planId || !["free", "pro", "enterprise"].includes(planId)) {
      return res.status(400).json({ message: "Invalid plan" });
    }

    // Stripe integration placeholder - for now, just update the plan tier
    // In production, this would create a Stripe checkout session
    if (planId !== "free") {
      return res.status(400).json({
        message: "Paid plans coming soon! Stripe integration is ready but not yet activated.",
        stripeReady: true,
      });
    }

    return res.json({ message: "You are on the Free plan", currentPlan: "free" });
  });

  const httpServer = createServer(app);
  return httpServer;
}

// ==================== HTML TEMPLATES ====================

function getSharePageHTML(name: string, imageUrl: string, createdAt: Date, allowDownload: boolean, viewCount: number, viewLimit: number | null): string {
  const date = new Date(createdAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const viewInfo = viewLimit ? `<span class="view-count">${viewCount} / ${viewLimit} views</span>` : "";
  const downloadBtn = allowDownload ? `
    <a href="${imageUrl}" download class="download-btn">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
        <polyline points="7 10 12 15 17 10"/>
        <line x1="12" y1="15" x2="12" y2="3"/>
      </svg>
      Download
    </a>` : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${name} - Shared via Otiqo Share</title>
  <meta property="og:image" content="${imageUrl}">
  <meta property="og:title" content="${name}">
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0F172A;
      color: #F8FAFC;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .container { max-width: 800px; width: 100%; text-align: center; }
    .brand {
      display: flex; align-items: center; justify-content: center;
      gap: 8px; margin-bottom: 32px; opacity: 0.7;
    }
    .brand svg { width: 20px; height: 20px; }
    .brand span { font-size: 14px; font-weight: 500; letter-spacing: 0.5px; }
    .image-wrapper {
      background: #1E293B; border-radius: 16px; overflow: hidden;
      box-shadow: 0 25px 50px rgba(0,0,0,0.3);
      ${!allowDownload ? 'user-select: none; -webkit-user-select: none; pointer-events: none;' : ''}
    }
    .image-wrapper img {
      width: 100%; max-height: 80vh; object-fit: contain; display: block;
      ${!allowDownload ? '-webkit-user-drag: none; user-drag: none;' : ''}
    }
    .meta { margin-top: 20px; color: #94A3B8; font-size: 13px; display: flex; gap: 16px; justify-content: center; align-items: center; flex-wrap: wrap; }
    .view-count { background: #1E293B; padding: 4px 12px; border-radius: 20px; font-size: 12px; }
    .download-btn {
      display: inline-flex; align-items: center; gap: 8px; margin-top: 20px;
      padding: 12px 24px; background: #0D9488; color: white; border: none;
      border-radius: 10px; font-size: 14px; font-weight: 600; cursor: pointer;
      text-decoration: none; transition: background 0.2s;
    }
    .download-btn:hover { background: #0F766E; }
    .no-download { margin-top: 20px; color: #64748B; font-size: 12px; }
    ${!allowDownload ? `
    body { -webkit-touch-callout: none; }
    img { pointer-events: none; }
    ` : ''}
  </style>
  ${!allowDownload ? `<script>document.addEventListener('contextmenu', e => e.preventDefault());</script>` : ''}
</head>
<body>
  <div class="container">
    <div class="brand">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
        <circle cx="8.5" cy="8.5" r="1.5"/>
        <polyline points="21 15 16 10 5 21"/>
      </svg>
      <span>Otiqo Share</span>
    </div>
    <div class="image-wrapper">
      <img src="${imageUrl}" alt="${name}" ${!allowDownload ? 'draggable="false"' : ''} />
    </div>
    <div class="meta">
      <span>Shared on ${date}</span>
      ${viewInfo}
    </div>
    ${downloadBtn}
    ${!allowDownload ? '<p class="no-download">Downloads are disabled for this file</p>' : ''}
  </div>
</body>
</html>`;
}

function getPasswordPageHTML(shareCode: string, error?: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Password Required - Otiqo Share</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0F172A; color: #F8FAFC; min-height: 100vh;
      display: flex; align-items: center; justify-content: center; padding: 24px;
    }
    .container { max-width: 400px; width: 100%; text-align: center; }
    .lock-icon { width: 64px; height: 64px; margin: 0 auto 24px; opacity: 0.5; }
    h2 { font-size: 22px; margin-bottom: 8px; }
    p { color: #94A3B8; font-size: 14px; margin-bottom: 24px; }
    form { display: flex; flex-direction: column; gap: 12px; }
    input {
      width: 100%; padding: 14px 16px; background: #1E293B; border: 1px solid #334155;
      border-radius: 10px; color: #F8FAFC; font-size: 15px; outline: none;
      text-align: center; letter-spacing: 2px;
    }
    input:focus { border-color: #0D9488; }
    button {
      padding: 14px; background: #0D9488; color: white; border: none;
      border-radius: 10px; font-size: 15px; font-weight: 600; cursor: pointer;
    }
    button:hover { background: #0F766E; }
    .error { color: #EF4444; font-size: 13px; margin-top: 8px; }
    .brand { display: flex; align-items: center; justify-content: center; gap: 8px; margin-bottom: 40px; opacity: 0.5; }
    .brand span { font-size: 14px; font-weight: 500; }
  </style>
</head>
<body>
  <div class="container">
    <div class="brand">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
        <circle cx="8.5" cy="8.5" r="1.5"/>
        <polyline points="21 15 16 10 5 21"/>
      </svg>
      <span>Otiqo Share</span>
    </div>
    <svg class="lock-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
      <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
    </svg>
    <h2>Password Protected</h2>
    <p>Enter the password to view this file</p>
    <form method="POST" action="/share/${shareCode}/unlock">
      <input type="password" name="password" placeholder="Enter password" required autofocus />
      <button type="submit">Unlock</button>
    </form>
    ${error ? `<p class="error">${error}</p>` : ''}
  </div>
</body>
</html>`;
}

function getExpiredHTML(message: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Unavailable - Otiqo Share</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0F172A; color: #F8FAFC; min-height: 100vh;
      display: flex; align-items: center; justify-content: center;
    }
    .container { text-align: center; padding: 40px; }
    .icon { font-size: 48px; margin-bottom: 16px; opacity: 0.3; }
    h2 { font-size: 20px; margin-bottom: 12px; }
    p { color: #94A3B8; font-size: 15px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="icon">🔒</div>
    <h2>Link Unavailable</h2>
    <p>${message}</p>
  </div>
</body>
</html>`;
}

function getNotFoundHTML(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Not Found - Otiqo Share</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0F172A; color: #F8FAFC; min-height: 100vh;
      display: flex; align-items: center; justify-content: center;
    }
    .container { text-align: center; }
    h1 { font-size: 48px; margin-bottom: 16px; opacity: 0.3; }
    p { color: #94A3B8; font-size: 16px; }
  </style>
</head>
<body>
  <div class="container">
    <h1>404</h1>
    <p>This shared image could not be found or has been removed.</p>
  </div>
</body>
</html>`;
}
