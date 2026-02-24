# Otiqo Share

## Overview

Otiqo Share is an enterprise-grade file sharing application by Otiqo, built with Expo (React Native) on the frontend and Express.js on the backend. Users can register, log in, upload images/videos/files, view them in a gallery with search/filter/sort, generate shareable links with advanced privacy controls (public/unlisted/private), set expiration dates and view limits, password-protect links, control downloads, and track access via audit logs. Admin users can manage all users, monitor system activity, moderate content, and adjust user quotas. The app includes subscription infrastructure (Stripe-ready, currently free tier only) with storage and upload limits per user, native share sheet integration, and rate limiting for security. Custom domain: share.qtiqo.com. Demo credentials: username "demo", password "demo123" (admin, email demo@qtiqo.com).

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend (Expo / React Native)

- **Framework**: Expo SDK 54 with expo-router for file-based routing
- **Navigation Structure**: Uses expo-router with three route groups:
  - `(auth)` — Login, register, and forgot-password screens
  - `(tabs)` — Main app with four tabs: Gallery, Upload, Profile, Admin (Admin tab only visible to admin users)
  - `image/[id]` — Individual image detail screen with privacy controls, share sheet, and audit logs
- **Auth Guard**: The root `_layout.tsx` wraps the app in an `AuthGuard` component that redirects unauthenticated users to login and authenticated users away from auth screens
- **State Management**: React Query (`@tanstack/react-query`) for server state, React Context for auth state (`AuthContext`)
- **Styling**: React Native StyleSheet (no external styling library), with a centralized color constants file at `constants/colors.ts`
- **Fonts**: Inter font family loaded via `@expo-google-fonts/inter`
- **Key Libraries**: expo-image for optimized image display, expo-image-picker for selecting photos, expo-clipboard for share links, expo-haptics for tactile feedback
- **Color Scheme**: Teal primary (#0D9488), coral accent, Inter font family

### Key Frontend Screens

- **Gallery** (`app/(tabs)/index.tsx`): 3-column grid with search bar, filter chips (All/Public/Unlisted/Private), sort options (Newest/Oldest/Largest/Smallest), privacy badges on items
- **Upload** (`app/(tabs)/upload.tsx`): Image picker with upload progress bar, cancel/retry, privacy quick-set chips, native share sheet after upload, "View Details" navigation
- **Image Detail** (`app/image/[id].tsx`): Full privacy settings (privacy level, downloads toggle, password protection, expiry date, view limits), link management (revoke/regenerate), share button with native share sheet, collapsible audit log viewer
- **Profile** (`app/(tabs)/profile.tsx`): Storage usage bar with color coding, plan tier badge, change password form, stats cards
- **Admin** (`app/(tabs)/admin.tsx`): Stats dashboard (users/files/storage/views), tab switcher (Users/Content/Logs), user management with quota editing, content moderation, audit log viewer

### Backend (Express.js)

- **Server**: Express 5 running on port 5000 (configured in `server/index.ts`)
- **API Prefix**: All API routes are under `/api/`
  - Auth: `/api/auth/*` (login, register, logout, me)
  - Images: `/api/images/*` (CRUD, settings, revoke, regenerate-link, audit-logs)
  - Admin: `/api/admin/*` (stats, users, images, audit-logs)
  - User: `/api/user/*` (storage, profile, change-password)
  - Plans: `/api/plans`, `/api/subscribe`
  - Share: `/share/:shareCode` (public share pages with password gate)
- **Authentication**: Session-based auth using `express-session`. Passwords are hashed with Node.js `crypto.scryptSync` with random salts
- **File Uploads**: Handled by `multer` with disk storage in an `uploads/` directory. Files limited to 50MB, supports images/videos/documents
- **Privacy Controls**: Public/unlisted/private sharing, password-protected links, expiring links, view limits, download controls, link revocation
- **Rate Limiting**: Applied to auth routes (5-10 req/min), upload (10 req/min), general API (60 req/min)
- **Audit Logging**: All actions logged with IP, user agent, timestamps
- **CORS**: Dynamic CORS configuration that allows Replit domains and localhost origins for development
- **Static File Serving**: The `uploads/` directory is served statically for file access

### Database

- **Database**: PostgreSQL (required via `DATABASE_URL` environment variable)
- **ORM**: Drizzle ORM with `drizzle-zod` for schema validation
- **Schema** (defined in `shared/schema.ts`):
  - `users` table: id (UUID), username (unique), email (unique), password (hashed), isAdmin, isBlocked, storageLimit, uploadLimit, planTier, createdAt
  - `images` table: id (UUID), userId (FK), filename, originalName, shareCode (unique), mimeType, size, privacy (public/unlisted/private), allowDownload, linkPassword (hashed), expiresAt, viewLimit, viewCount, isRevoked, createdAt
  - `auditLogs` table: id (UUID), imageId (FK nullable), userId (FK nullable), action, ip, userAgent, details, createdAt
- **Migrations**: Managed via `drizzle-kit push`
- **Connection**: Uses `pg.Pool` in `server/db.ts`
- **Seeding**: `server/seed.ts` creates a demo user (username: "demo", password: "demo123", admin)

### Storage Pattern

- **Storage Interface**: `server/storage.ts` defines an `IStorage` interface with a `DatabaseStorage` implementation
- **File Storage**: Files stored on disk in the `uploads/` directory
- **Quota Tracking**: Per-user storage and upload limits enforced

### Subscription Infrastructure

- **Plans**: Free (500MB/10MB), Pro ($9.99/mo, 10GB/100MB), Enterprise ($29.99/mo, 100GB/500MB)
- **Stripe Ready**: Plan infrastructure with Stripe price IDs configured, subscription endpoint ready for Stripe checkout integration
- **Current State**: Free tier only, paid plans return "coming soon" message

### Build & Deployment

- **Development**: Two processes run simultaneously — Expo dev server (`expo:dev`) and Express server (`server:dev` using tsx)
- **Production Build**: `expo:static:build` creates a static web bundle, `server:build` bundles the server with esbuild
- **Production Run**: `server:prod` serves both the API and the static frontend bundle

### Shared Code

- The `shared/` directory contains code shared between frontend and backend, primarily the database schema (`shared/schema.ts`) and Zod validation schemas

## External Dependencies

- **PostgreSQL**: Primary database, connected via `DATABASE_URL` environment variable
- **Expo ecosystem**: expo-router, expo-image, expo-image-picker, expo-haptics, expo-clipboard, expo-blur, expo-linear-gradient, expo-location, expo-web-browser
- **Drizzle ORM + drizzle-kit**: Database ORM and migration tooling for PostgreSQL
- **React Query**: Server state management and data fetching/caching
- **Express Session**: Server-side session management (uses default in-memory store)
- **Multer**: Multipart form data handling for file uploads
- **patch-package**: Applied via postinstall script for patching node_modules
