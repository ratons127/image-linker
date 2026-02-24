import {
  type User,
  type InsertUser,
  type Image,
  type InsertImage,
  users,
  images,
} from "@shared/schema";
import { db } from "./db";
import { eq, desc, ne, sql } from "drizzle-orm";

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
  updateUser(id: string, data: Partial<Pick<User, "username" | "email" | "isBlocked" | "isAdmin">>): Promise<User | undefined>;
  deleteUser(id: string): Promise<boolean>;
  getImageCountByUser(userId: string): Promise<number>;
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
    data: Partial<Pick<User, "username" | "email" | "isBlocked" | "isAdmin">>
  ): Promise<User | undefined> {
    const [user] = await db
      .update(users)
      .set(data)
      .where(eq(users.id, id))
      .returning();
    return user;
  }

  async deleteUser(id: string): Promise<boolean> {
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
}

export const storage = new DatabaseStorage();
