# Deployment and moving providers

The API is built so that **no code depends on a hosting provider**. Moving from Azure to
Google Cloud, AWS, or a plain server takes three things: settings (environment variables),
a database restore, and a copy of the photo bucket. You do not rebuild or change the app.

## The three building blocks

| Piece | What we use | Works on |
|---|---|---|
| App | One Docker image, `ghcr.io/zeroplastic-movement/zeroplastic-api` (built by `.github/workflows/ci.yml` on every push to `main`) | Azure App Service, Google Cloud Run, AWS App Runner/ECS, any VPS with Docker |
| Database | Plain PostgreSQL 16 (no provider extensions) | Azure Flexible Server, Google Cloud SQL, AWS RDS, Neon, Supabase, self-hosted |
| Photos and flyers | Any S3-compatible bucket (`STORAGE_*` settings) | Cloudflare R2, AWS S3, Google Cloud Storage, MinIO |

Only one file is provider-specific: `.github/workflows/deploy.yml`. It has a job per
host (`azure-app-service`, `vps-ssh`). Adding a host means adding a job there.

## Settings the app needs

Every host gets the same environment variables. `backend/.env.example` lists them all.
In production the app refuses to start if any required one is missing.

| Variable | Example |
|---|---|
| `DATABASE_URL` | `postgresql://user:pass@host:5432/zeroplastic?sslmode=require` |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | long random strings (keep the same values when moving, or everyone is logged out) |
| `STORAGE_ENDPOINT`, `STORAGE_REGION`, `STORAGE_BUCKET` | `https://<account>.r2.cloudflarestorage.com`, `auto`, `zeroplastic-media` |
| `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` | bucket API keys |
| `STORAGE_PUBLIC_URL` | `https://media.<your-domain>` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` | any SMTP service, for sign-in codes and portal password links |
| `ACS_CONNECTION_STRING`, `ACS_EMAIL_FROM`, `ACS_EMAIL_REPLY_TO` | optional: Azure Communication Services Email, only for the email to old Volunteers; empty = that email is off |
| `REVIEW_ACCOUNT_EMAIL`, `REVIEW_ACCOUNT_CODE` | optional: one ordinary Volunteer account that app store reviewers open with a fixed 6-digit code (no email is sent); empty = off. Never a real person's email |
| `GOOGLE_CLIENT_IDS`, `APPLE_CLIENT_IDS` | OAuth client ids of the mobile app (comma-separated) |
| `PORTAL_URL` | web portal address, used in "set your password" links |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | optional: Firebase service account JSON (or base64) to send phone pushes; empty = pushes only logged |
| `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID` | optional: Apple push key (.p8 contents or base64; a key pasted on one line is fine), its Key ID and Team ID for iPhone pushes; `APNS_BUNDLE_ID` defaults to `lk.zeroplastic` |
| `PORT` | set by most hosts automatically; defaults to 8080 in the image |

**Use your own domains** for both the API (`api.<your-domain>`) and photos
(`media.<your-domain>`). The mobile app and saved photo URLs then never change when the
provider does. You only re-point DNS.

**First portal super admin** (once per new database): run
`node dist/scripts/createSuperAdmin.js you@example.org "Your Name"` inside the container
(`docker compose exec api ...` on a VPS, the SSH console on Azure). It prints and emails a
"set your password" link. All other portal accounts are created by the super admin in the portal.

On start the container runs `prisma migrate deploy` (applies any new database changes),
then starts the API. Health checks: `GET /health` (app) and `GET /db-health` (database).

## Running on each kind of host

**Any server with Docker (cheapest, most portable).**
On the server: install Docker, clone this repo, then:
```bash
cp backend/.env.example backend/.env       # fill in values
cp deploy/.env.example deploy/.env         # set API_DOMAIN
cd deploy && docker compose -f docker-compose.prod.yml up -d
# add --profile local-db to also run PostgreSQL on the same server
```
Caddy gets HTTPS certificates automatically. Updates: run the Deploy workflow with target `vps-ssh`.

**Azure App Service.** Create a Linux Web App with publish mode *Container*, image
`ghcr.io/zeroplastic-movement/zeroplastic-api:latest`, and add the settings above under
*Environment variables*. Add the publish profile as the repo secret `AZURE_WEBAPP_PUBLISH_PROFILE`.
Releases: run the Deploy workflow with target `azure-app-service`.

**Google Cloud Run.** `gcloud run deploy zeroplastic-api --image <image> --set-env-vars ...`
(Cloud Run can't pull from ghcr.io directly; copy the image to Artifact Registry first.)

**AWS App Runner.** Create a service from the image (copy it to ECR first) and set the same variables.

If the GitHub package is private, the host needs a GitHub token with `read:packages` to pull it.

## Moving to a new provider (checklist)

1. **Set up the new database** (empty PostgreSQL 16) and **new bucket** (with a public custom domain if possible).
2. **Start the app on the new host** with the new settings, but don't point the domain at it yet.
3. **Pick a short maintenance window.** Stop writes on the old host (scale to zero or stop it).
4. **Copy the database**:
   ```bash
   DATABASE_URL=<old> deploy/scripts/backup-db.sh ./backups
   DATABASE_URL=<new> deploy/scripts/restore-db.sh ./backups/zeroplastic-<time>.dump
   ```
5. **Copy photos and flyers**: set `OLD_*` / `NEW_*` variables and run `deploy/scripts/copy-media.sh`.
   If `media.<your-domain>` now points at the new bucket, all saved photo URLs keep working.
6. **Re-point DNS** for `api.<your-domain>` (and `media.<your-domain>`) to the new host.
7. **Check** `https://api.<your-domain>/health` and `/db-health`, log in from the app, open a photo.
8. Keep the old setup for a week, then delete it.

## Backups (on any provider)

- Use the provider's daily automatic backups.
- **Also** keep a provider-independent copy: run `deploy/scripts/backup-db.sh` weekly (or nightly by
  cron on a VPS) and store the file somewhere else, e.g. a different bucket or provider. This is what
  makes leaving a provider possible even if you lose access to it.
