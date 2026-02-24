# Linux VM Hosting + Google Play Release (Step-by-Step)

This project has a Node/Express backend (`server/`) plus Expo app code (`app/`).

## 1) Set production app identifiers (required before Play release)

Edit `app.json` and replace placeholder IDs:

- `expo.android.package` -> your unique package ID (example: `com.yourcompany.imagelinker`)
- `expo.ios.bundleIdentifier` -> matching iOS identifier (optional for Android release, but set it now)
- `expo.scheme` -> your app scheme (example: `imagelinker`)

Do not publish to Play with `com.myapp`.

## 2) Prepare Linux VM

Example VM: Ubuntu 24.04 LTS

Install packages:

```bash
sudo apt update
sudo apt install -y nginx certbot python3-certbot-nginx git curl build-essential
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

Install PostgreSQL on the VM (or use managed Postgres):

```bash
sudo apt install -y postgresql postgresql-contrib
```

## 3) Create app directory and upload code

```bash
sudo mkdir -p /opt/image-linker
sudo chown -R $USER:$USER /opt/image-linker
git clone <your-repo-url> /opt/image-linker
cd /opt/image-linker
npm install
```

## 4) Create production environment file

Use `.env.production.example` as the template:

```bash
cp .env.production.example .env.production
nano .env.production
```

Minimum required values:

- `NODE_ENV=production`
- `EXPO_PUBLIC_DOMAIN=imagelink.qtiqo.com`
- `ALLOWED_ORIGINS=https://imagelink.qtiqo.com`
- `TRUST_PROXY=true`
- `DATABASE_URL=...`
- `SESSION_SECRET=<long random string>`

If using forgot-password email:

- `SMTP_EMAIL`
- `SMTP_APP_PASSWORD`

## 5) Build app assets + backend

The server expects Expo static output in `static-build/`.

```bash
npm run expo:static:build
npm run server:build
```

## 6) Run database schema migration

```bash
npx drizzle-kit push
```

## 7) Configure systemd service

Install the included service file:

```bash
sudo cp deploy/image-linker.service /etc/systemd/system/image-linker.service
sudo systemctl daemon-reload
sudo systemctl enable image-linker
sudo systemctl start image-linker
sudo systemctl status image-linker
```

## 8) Configure Nginx reverse proxy

The included `deploy/nginx-image-linker.conf` already uses `imagelink.qtiqo.com`. Install it:

```bash
sudo cp deploy/nginx-image-linker.conf /etc/nginx/sites-available/image-linker
sudo ln -s /etc/nginx/sites-available/image-linker /etc/nginx/sites-enabled/image-linker
sudo nginx -t
sudo systemctl reload nginx
```

## 9) Enable HTTPS (required for secure cookies and Play release backend)

```bash
sudo certbot --nginx -d imagelink.qtiqo.com
```

After HTTPS is live, verify:

- app loads at `https://imagelink.qtiqo.com`
- API works at `https://imagelink.qtiqo.com/api/...`
- uploads are served from `https://imagelink.qtiqo.com/uploads/...`

## 10) Persistent uploads and backups

Uploaded files are stored on local disk in `uploads/`. Add backups.

Recommended:

- attach a separate volume for `/opt/image-linker/uploads`
- back up database + uploads daily

## 11) Set up Expo EAS for Play Store

Install EAS CLI locally:

```bash
npm install -g eas-cli
eas login
```

This repo already includes `eas.json`.

## 12) Build Android App Bundle (.aab)

From your project root:

```bash
eas build -p android --profile production
```

EAS will prompt for Android keystore setup if not configured yet. Let EAS manage it unless you already have one.

## 13) Google Play Console setup

In Play Console:

- Create app
- Use the same package name you set in `app.json`
- Complete store listing
- Complete Data Safety form
- Complete Content Rating
- Set app category and contact details

## 14) Upload and test internally first

Create an Internal testing release and upload the `.aab` from EAS.

Test on a real Android device:

- login/register
- upload image
- copy/share links
- open deep links (custom scheme links)
- forgot password email flow

## 15) Publish to production

Promote internal -> closed/open -> production after validation.

## 16) Ongoing operations checklist

- rotate `SESSION_SECRET` only with a planned logout event
- monitor disk usage (`uploads/`)
- monitor DB size
- renew domain/SSL (certbot usually auto-renews)
- apply security updates on the VM
