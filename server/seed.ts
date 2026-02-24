import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { users, images } from "../shared/schema";
import { randomBytes, scryptSync } from "crypto";
import * as fs from "fs";
import * as path from "path";
import { eq } from "drizzle-orm";

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

async function seed() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL must be set");
  }

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool);

  console.log("Seeding database...");

  const existingUser = await db
    .select()
    .from(users)
    .where(eq(users.username, "demo"));
  if (existingUser.length > 0) {
    console.log("Demo user already exists, skipping seed.");
    await pool.end();
    return;
  }

  const [demoUser] = await db
    .insert(users)
    .values({
      username: "demo",
      email: "demo@pixeldrop.app",
      password: hashPassword("demo123"),
    })
    .returning();

  console.log(`Created demo user: ${demoUser.username} (password: demo123)`);

  const uploadsDir = path.resolve(process.cwd(), "uploads");
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const sampleImages = [
    { name: "sunset-beach.jpg", color: "#FF6B35", label: "Sunset Beach" },
    { name: "mountain-view.jpg", color: "#2EC4B6", label: "Mountain View" },
    { name: "city-lights.jpg", color: "#5B5EA6", label: "City Lights" },
    { name: "forest-path.jpg", color: "#3A7D44", label: "Forest Path" },
  ];

  for (const sample of sampleImages) {
    const filename = `sample-${Date.now()}-${randomBytes(4).toString("hex")}.jpg`;
    const filePath = path.join(uploadsDir, filename);

    const width = 800;
    const height = 600;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <defs>
        <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" style="stop-color:${sample.color};stop-opacity:1"/>
          <stop offset="100%" style="stop-color:${adjustColor(sample.color, -40)};stop-opacity:1"/>
        </linearGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="url(#g)"/>
      <circle cx="${width * 0.7}" cy="${height * 0.3}" r="${height * 0.15}" fill="rgba(255,255,255,0.15)"/>
      <circle cx="${width * 0.3}" cy="${height * 0.6}" r="${height * 0.2}" fill="rgba(255,255,255,0.08)"/>
      <rect x="${width * 0.1}" y="${height * 0.75}" width="${width * 0.8}" height="3" rx="1.5" fill="rgba(255,255,255,0.2)"/>
      <text x="${width / 2}" y="${height / 2}" text-anchor="middle" dominant-baseline="middle" fill="rgba(255,255,255,0.9)" font-family="sans-serif" font-size="36" font-weight="bold">${sample.label}</text>
    </svg>`;

    fs.writeFileSync(filePath, svg);

    const shareCode = randomBytes(6).toString("base64url");
    await db.insert(images).values({
      userId: demoUser.id,
      filename,
      originalName: sample.name,
      shareCode,
      mimeType: "image/svg+xml",
      size: Buffer.byteLength(svg),
    });

    console.log(`Created sample image: ${sample.name} (share code: ${shareCode})`);
  }

  console.log("\nSeed complete!");
  console.log("Login with: username=demo, password=demo123");
  await pool.end();
}

function adjustColor(hex: string, amount: number): string {
  const num = parseInt(hex.replace("#", ""), 16);
  const r = Math.max(0, Math.min(255, ((num >> 16) & 0xff) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0xff) + amount));
  const b = Math.max(0, Math.min(255, (num & 0xff) + amount));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

seed().catch(console.error);
