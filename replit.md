# PixelDrop

## Overview

PixelDrop is a full-stack image sharing application built with Expo (React Native) on the frontend and Express.js on the backend. Users can register, log in, upload images, view them in a gallery, and generate shareable links for individual images. The app runs as a mobile-first experience (iOS/Android/Web) with a dedicated Express API server handling authentication, image storage, and sharing functionality.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend (Expo / React Native)

- **Framework**: Expo SDK 54 with expo-router for file-based routing
- **Navigation Structure**: Uses expo-router with three route groups:
  - `(auth)` — Login, register, and forgot-password screens
  - `(tabs)` — Main app with four tabs: Gallery, Upload, Profile, Admin (Admin tab only visible to admin users)
  - `image/[id]` — Individual image detail screen
- **Auth Guard**: The root `_layout.tsx` wraps the app in an `AuthGuard` component that redirects unauthenticated users to login and authenticated users away from auth screens
- **State Management**: React Query (`@tanstack/react-query`) for server state, React Context for auth state (`AuthContext`)
- **Styling**: React Native StyleSheet (no external styling library), with a centralized color constants file at `constants/colors.ts`
- **Fonts**: Inter font family loaded via `@expo-google-fonts/inter`
- **Key Libraries**: expo-image for optimized image display, expo-image-picker for selecting photos, expo-clipboard for share links, expo-haptics for tactile feedback

### Backend (Express.js)

- **Server**: Express 5 running on port 5000 (configured in `server/index.ts`)
- **API Prefix**: All API routes are under `/api/` (auth routes at `/api/auth/*`, image routes at `/api/images/*`, admin routes at `/api/admin/*`)
- **Authentication**: Session-based auth using `express-session`. Passwords are hashed with Node.js `crypto.scryptSync` with random salts
- **File Uploads**: Handled by `multer` with disk storage in an `uploads/` directory. Files are limited to 10MB and must be images
- **Image Sharing**: Each uploaded image gets a unique share code (base64url-encoded random bytes) for public sharing
- **CORS**: Dynamic CORS configuration that allows Replit domains and localhost origins for development
- **Static File Serving**: The `uploads/` directory is served statically for image access. In production, a pre-built static web bundle is served from `dist/`

### Database

- **Database**: PostgreSQL (required via `DATABASE_URL` environment variable)
- **ORM**: Drizzle ORM with `drizzle-zod` for schema validation
- **Schema** (defined in `shared/schema.ts`):
  - `users` table: id (UUID, auto-generated), username (unique), email (unique), password (hashed), isAdmin (boolean), isBlocked (boolean), createdAt
  - `images` table: id (UUID, auto-generated), userId (FK to users), filename, originalName, shareCode (unique), mimeType, size, createdAt
- **Migrations**: Managed via `drizzle-kit push` (see `drizzle.config.ts`)
- **Connection**: Uses `pg.Pool` in `server/db.ts`
- **Seeding**: `server/seed.ts` creates a demo user (username: "demo", password: "demo123")

### Storage Pattern

- **Storage Interface**: `server/storage.ts` defines an `IStorage` interface with a `DatabaseStorage` implementation, allowing the storage backend to be swapped if needed
- **File Storage**: Images are stored on disk in the `uploads/` directory (not in the database)

### Build & Deployment

- **Development**: Two processes run simultaneously — Expo dev server (`expo:dev`) and Express server (`server:dev` using tsx)
- **Production Build**: `expo:static:build` creates a static web bundle via a custom build script (`scripts/build.js`), and `server:build` bundles the server with esbuild
- **Production Run**: `server:prod` serves both the API and the static frontend bundle

### Shared Code

- The `shared/` directory contains code shared between frontend and backend, primarily the database schema (`shared/schema.ts`) and Zod validation schemas derived from it

## External Dependencies

- **PostgreSQL**: Primary database, connected via `DATABASE_URL` environment variable. Required for all data persistence
- **Expo ecosystem**: expo-router, expo-image, expo-image-picker, expo-haptics, expo-clipboard, expo-blur, expo-linear-gradient, expo-location, expo-web-browser
- **Drizzle ORM + drizzle-kit**: Database ORM and migration tooling for PostgreSQL
- **React Query**: Server state management and data fetching/caching
- **Express Session**: Server-side session management (uses default in-memory store — note: not production-ready without a session store like connect-pg-simple)
- **Multer**: Multipart form data handling for image uploads
- **patch-package**: Applied via postinstall script for patching node_modules