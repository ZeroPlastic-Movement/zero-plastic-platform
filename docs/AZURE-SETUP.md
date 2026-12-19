# Azure setup checklist (not done yet)

**Nothing in Azure has been created or changed for this app yet.** Someone with Azure access
does these steps once. Everything goes in a **new resource group** that is kept separate from
existing systems (the current `zeroplastic-api` app, ERPNext/HR and anything else).
The existing `zeroplastic-api` Web App and its database are left untouched; delete them later
only if nothing else uses them.

Region: **Southeast Asia (Singapore)** or **Central India**, whichever is closest for most volunteers.
Use the same region for every item below.

## 1. Resource group
- [ ] Create resource group **`rg-zeroplastic-app-prod`** (and later `rg-zeroplastic-app-dev` for testing, same steps on the smallest sizes).

## 2. Database (new, separate)
- [ ] Create **Azure Database for PostgreSQL – Flexible Server** in that group:
  - Name: `zeroplastic-app-db`, PostgreSQL **16**
  - Compute: **Burstable B1ms** to start (move to B2s before launch)
  - Storage: 32 GB, auto-grow on
  - Backups: 14 days, geo-redundant **off** to start
  - Networking: public access, tick "Allow public access from any Azure service"; add your own IP only if you need to connect from your computer
  - Admin user + strong password (keep it in a password manager)
- [ ] Create database **`zeroplastic`** on that server.
- [ ] Connection string for the app:
  `postgresql://<admin>:<password>@zeroplastic-app-db.postgres.database.azure.com:5432/zeroplastic?sslmode=require`

## 3. App (new, separate)
- [ ] Create **App Service plan**: Linux, **Basic B1** (`asp-zeroplastic-app`).
- [ ] Create **Web App**: name e.g. `zeroplastic-app-api`, publish **Container**, OS Linux, that plan.
  - Image source: other registry, `ghcr.io/zeroplastic-movement/zeroplastic-api:latest`
    (make the GitHub package public once it's first published, or add a GitHub token with `read:packages` as registry credentials).
- [ ] Configuration → **Environment variables**: add every variable from `backend/.env.example`
  (`DATABASE_URL`, `JWT_*`, `STORAGE_*`, `SMTP_*`, `EMAIL_FROM`, `GOOGLE_CLIENT_IDS`, `APPLE_CLIENT_IDS`, `PORTAL_URL`),
  plus `NODE_ENV=production` and `WEBSITES_PORT=8080`.
- [ ] Configuration → General: **Always on = On**. Health check path: **`/health`**.
- [ ] Download the **publish profile** and add it to GitHub as repository secret **`AZURE_WEBAPP_PUBLISH_PROFILE`**.
  Add repository variable **`AZURE_WEBAPP_NAME`** = the Web App name.

## 4. Photo storage (outside Azure, on purpose)
The app stores files through the S3 API so it can move between clouds. Azure Blob Storage does not
speak the S3 API, so use **Cloudflare R2** (cheapest, free downloads):
- [ ] Create R2 bucket `zeroplastic-media`; create an API token with read/write on it.
- [ ] Connect a custom domain (e.g. `media.<your-domain>`) to the bucket for public reads.
- [ ] Put the values in `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_PUBLIC_URL`.

## 5. Email
Any SMTP service works (Azure Communication Services Email, Amazon SES, Brevo, SendGrid...).
- [ ] Verify your sending domain with the provider, then set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`.

## 6. Google and Apple sign-in
- [ ] Google Cloud console: OAuth client IDs for Android, iOS (and web if needed) → `GOOGLE_CLIENT_IDS` (comma-separated).
- [ ] Apple Developer: enable Sign in with Apple for the iOS app id → `APPLE_CLIENT_IDS` (the bundle id).

## 7. Domain
- [ ] Add custom domain `api.<your-domain>` to the Web App with a free App Service managed certificate.

## 8. First deploy and first super admin
- [ ] Merge the PR (CI publishes the image), then GitHub → Actions → **Deploy** → target `azure-app-service`.
- [ ] Check `https://api.<your-domain>/health` and `/db-health` both say OK.
- [ ] Create the first portal super admin: Web App → **SSH** console, then run
  `node dist/scripts/createSuperAdmin.js you@your-domain "Your Name"`.
  It prints a one-time "set your password" link (also emailed). Everyone else gets portal access from you inside the portal.

## Rough monthly cost (list prices, check the Azure calculator)
App Service B1 ~$13 · PostgreSQL B1ms + 32 GB ~$15 · R2 ~$0 at first · email ~$0 at this volume → **about $30/month** to start.
