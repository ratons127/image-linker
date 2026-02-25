# Launch Note (Play Store + Production)

Domain: `imagelink.qtiqo.com`
Android package: `com.ratons127.imagelinker`
App scheme: `imagelinker`

## Next Steps

1. Set up PostgreSQL and configure `.env.production` on the VM.
2. Build and start backend on the VM:
   - `npm run expo:static:build`
   - `npm run server:build`
   - `npx drizzle-kit push`
   - start `image-linker` systemd service
3. Configure Nginx and SSL for `imagelink.qtiqo.com`.
4. Build Android `.aab` with EAS:
   - `eas build -p android --profile production`
5. Download the `.aab` from the EAS build page.
6. Upload to Google Play Console (Internal testing first), test, then release to production.

## Important

- Do not change the Android package name after publishing.
- Keep HTTPS active on `https://imagelink.qtiqo.com`.
- Keep `SESSION_SECRET` private and set in `.env.production`.
