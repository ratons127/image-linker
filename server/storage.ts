import {
  type User,
  type InsertUser,
  type Image,
  type InsertImage,
  type AuditLog,
  users,
  images,
  auditLogs,
} from "@shared/schema";
import { db } from "./db";
import { eq, desc, sql, ilike, and, or, asc } from "drizzle-orm";

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  getImagesByUser(userId: string): Promise<Image[]>;
  getImageById(id: string): Promise<Image | undefined>;
  getImageByShareCode(shareCode: string): Promise<Image | undefined>;
  createImage(image: InsertImage): Promise<Image>;
  deleteImage(id: string, userId: string): Promise<boolean>;
  getAllUsers(): Promise<User[]>;
  updateUser(id: string, data: Partial<Pick<User, "username" | "email" | "isBlocked" | "isAdmin" | "storageLimit" | "uploadLimit" | "planTier">>): Promise<User | undefined>;
  deleteUser(id: string): Promise<boolean>;
  getImageCountByUser(userId: string): Promise<number>;
  getStorageUsedByUser(userId: string): Promise<number>;
  updateImage(id: string, data: Partial<Pick<Image, "privacy" | "allowDownload" | "linkPassword" | "expiresAt" | "viewLimit" | "isRevoked" | "viewCount" | "shareCode">>): Promise<Image | undefined>;
  createAuditLog(data: { imageId?: string; userId?: string; action: string; ip?: string; userAgent?: string; details?: string }): Promise<AuditLog>;
  getAuditLogsByImage(imageId: string): Promise<AuditLog[]>;
  getAuditLogsByUser(userId: string): Promise<AuditLog[]>;
  getAllAuditLogs(limit?: number): Promise<AuditLog[]>;
  getAllImages(): Promise<Image[]>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.username, username));
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email));
    return user;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async getImagesByUser(userId: string): Promise<Image[]> {
    return db
      .select()
      .from(images)
      .where(eq(images.userId, userId))
      .orderBy(desc(images.createdAt));
  }

  async getImageById(id: string): Promise<Image | undefined> {
    const [image] = await db.select().from(images).where(eq(images.id, id));
    return image;
  }

  async getImageByShareCode(shareCode: string): Promise<Image | undefined> {
    const [image] = await db
      .select()
      .from(images)
      .where(eq(images.shareCode, shareCode));
    return image;
  }

  async createImage(insertImage: InsertImage): Promise<Image> {
    const [image] = await db.insert(images).values(insertImage).returning();
    return image;
  }

  async deleteImage(id: string, userId: string): Promise<boolean> {
    await db.delete(auditLogs).where(eq(auditLogs.imageId, id));
    const result = await db
      .delete(images)
      .where(eq(images.id, id))
      .returning();
    return result.length > 0;
  }

  async getAllUsers(): Promise<User[]> {
    return db.select().from(users).orderBy(desc(users.createdAt));
  }

  async updateUser(
    id: string,
    data: Partial<Pick<User, "username" | "email" | "isBlocked" | "isAdmin" | "storageLimit" | "uploadLimit" | "planTier">>
  ): Promise<User | undefined> {
    const [user] = await db
      .update(users)
      .set(data)
      .where(eq(users.id, id))
      .returning();
    return user;
  }

  async deleteUser(id: string): Promise<boolean> {
    const userImages = await db.select({ id: images.id }).from(images).where(eq(images.userId, id));
    for (const img of userImages) {
      await db.delete(auditLogs).where(eq(auditLogs.imageId, img.id));
    }
    await db.delete(auditLogs).where(eq(auditLogs.userId, id));
    await db.delete(images).where(eq(images.userId, id));
    const result = await db.delete(users).where(eq(users.id, id)).returning();
    return result.length > 0;
  }

  async getImageCountByUser(userId: string): Promise<number> {
    const result = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(images)
      .where(eq(images.userId, userId));
    return result[0]?.count ?? 0;
  }

  async getStorageUsedByUser(userId: string): Promise<number> {
    const result = await db
      .select({ total: sql<number>`coalesce(sum(size), 0)::int` })
      .from(images)
      .where(eq(images.userId, userId));
    return result[0]?.total ?? 0;
  }

  async updateImage(
    id: string,
    data: Partial<Pick<Image, "privacy" | "allowDownload" | "linkPassword" | "expiresAt" | "viewLimit" | "isRevoked" | "viewCount" | "shareCode">>
  ): Promise<Image | undefined> {
    const [image] = await db
      .update(images)
      .set(data)
      .where(eq(images.id, id))
      .returning();
    return image;
  }

  async createAuditLog(data: {
    imageId?: string;
    userId?: string;
    action: string;
    ip?: string;
    userAgent?: string;
    details?: string;
  }): Promise<AuditLog> {
    const [log] = await db.insert(auditLogs).values(data).returning();
    return log;
  }

  async getAuditLogsByImage(imageId: string): Promise<AuditLog[]> {
    return db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.imageId, imageId))
      .orderBy(desc(auditLogs.createdAt));
  }

  async getAuditLogsByUser(userId: string): Promise<AuditLog[]> {
    return db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.userId, userId))
      .orderBy(desc(auditLogs.createdAt));
  }

  async getAllAuditLogs(limit = 100): Promise<AuditLog[]> {
    return db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);
  }

  async getAllImages(): Promise<Image[]> {
    return db.select().from(images).orderBy(desc(images.createdAt));
  }
}

export const storage = new DatabaseStorage();
