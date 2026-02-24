import type { Express, Request, Response } from "express";
import { createServer, type Server } from "node:http";
import session from "express-session";
import multer from "multer";
import { randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { storage } from "./storage";
import * as fs from "fs";
import * as path from "path";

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
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed"));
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

export async function registerRoutes(app: Express): Promise<Server> {
  app.use(
    session({
      secret: process.env.SESSION_SECRET || "dev-secret-change-me",
      resave: false,
      saveUninitialized: false,
      cookie: {
        secure: false,
        httpOnly: true,
        maxAge: 7 * 24 * 60 * 60 * 1000,
        sameSite: "lax",
      },
    })
  );

  app.post("/api/auth/register", async (req: Request, res: Response) => {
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

  app.post("/api/auth/login", async (req: Request, res: Response) => {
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

    return res.json({
      id: user.id,
      username: user.username,
      email: user.email,
      isAdmin: user.isAdmin,
    });
  });

  app.post("/api/auth/forgot-password", async (req: Request, res: Response) => {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ message: "Email is required" });
    }

    const user = await storage.getUserByEmail(email);
    if (!user) {
      return res.json({
        message:
          "If an account with that email exists, a reset link has been sent.",
      });
    }

    return res.json({
      message:
        "If an account with that email exists, a reset link has been sent.",
    });
  });

  app.post(
    "/api/images/upload",
    requireAuth,
    upload.single("image"),
    async (req: Request, res: Response) => {
      try {
        const file = req.file;
        if (!file) {
          return res.status(400).json({ message: "No image file provided" });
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

        return res.json(image);
      } catch (error) {
        console.error("Upload error:", error);
        return res.status(500).json({ message: "Failed to upload image" });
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

  app.use("/uploads", (req, res, next) => {
    res.setHeader("Cache-Control", "public, max-age=31536000");
    next();
  }, express.static(UPLOADS_DIR));

  app.get("/api/share/:code", async (req: Request, res: Response) => {
    try {
      const image = await storage.getImageByShareCode(req.params.code);
      if (!image) {
        return res.status(404).json({ message: "Image not found" });
      }
      return res.json({
        id: image.id,
        originalName: image.originalName,
        shareCode: image.shareCode,
        mimeType: image.mimeType,
        createdAt: image.createdAt,
      });
    } catch (error) {
      return res.status(500).json({ message: "Failed to load shared image" });
    }
  });

  app.get("/share/:code", async (req: Request, res: Response) => {
    try {
      const image = await storage.getImageByShareCode(req.params.code);
      if (!image) {
        return res.status(404).send(getNotFoundHTML());
      }

      const forwardedProto = req.header("x-forwarded-proto") || req.protocol || "https";
      const forwardedHost = req.header("x-forwarded-host") || req.get("host");
      const baseUrl = `${forwardedProto}://${forwardedHost}`;
      const imageUrl = `${baseUrl}/uploads/${image.filename}`;

      return res.send(getSharePageHTML(image.originalName, imageUrl, image.createdAt));
    } catch (error) {
      return res.status(500).send("Error loading shared image");
    }
  });

  // ==================== ADMIN ROUTES ====================

  app.get("/api/admin/users", requireAdmin, async (req: Request, res: Response) => {
    try {
      const allUsers = await storage.getAllUsers();
      const usersWithCounts = await Promise.all(
        allUsers.map(async (u) => {
          const imageCount = await storage.getImageCountByUser(u.id);
          return {
            id: u.id,
            username: u.username,
            email: u.email,
            isAdmin: u.isAdmin,
            isBlocked: u.isBlocked,
            createdAt: u.createdAt,
            imageCount,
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
      const { username, email } = req.body;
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

      const updated = await storage.updateUser(req.params.id, updateData);
      return res.json({
        id: updated!.id,
        username: updated!.username,
        email: updated!.email,
        isAdmin: updated!.isAdmin,
        isBlocked: updated!.isBlocked,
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

  const httpServer = createServer(app);
  return httpServer;
}

function getSharePageHTML(name: string, imageUrl: string, createdAt: Date): string {
  const date = new Date(createdAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${name} - Shared via PixelDrop</title>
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
    .container {
      max-width: 800px;
      width: 100%;
      text-align: center;
    }
    .brand {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      margin-bottom: 32px;
      opacity: 0.7;
    }
    .brand svg { width: 20px; height: 20px; }
    .brand span { font-size: 14px; font-weight: 500; letter-spacing: 0.5px; }
    .image-wrapper {
      background: #1E293B;
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 25px 50px rgba(0,0,0,0.3);
    }
    .image-wrapper img {
      width: 100%;
      max-height: 80vh;
      object-fit: contain;
      display: block;
    }
    .meta {
      margin-top: 20px;
      color: #94A3B8;
      font-size: 13px;
    }
    .download-btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-top: 20px;
      padding: 12px 24px;
      background: #0D9488;
      color: white;
      border: none;
      border-radius: 10px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      transition: background 0.2s;
    }
    .download-btn:hover { background: #0F766E; }
  </style>
</head>
<body>
  <div class="container">
    <div class="brand">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
        <circle cx="8.5" cy="8.5" r="1.5"/>
        <polyline points="21 15 16 10 5 21"/>
      </svg>
      <span>PixelDrop</span>
    </div>
    <div class="image-wrapper">
      <img src="${imageUrl}" alt="${name}" />
    </div>
    <p class="meta">Shared on ${date}</p>
    <a href="${imageUrl}" download class="download-btn">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
        <polyline points="7 10 12 15 17 10"/>
        <line x1="12" y1="15" x2="12" y2="3"/>
      </svg>
      Download
    </a>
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
  <title>Not Found - PixelDrop</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0F172A;
      color: #F8FAFC;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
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

import express from "express";
