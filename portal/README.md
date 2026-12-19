# Zero Plastic web portal

The web portal for chapter leaders, District Directors and the super admin.
Volunteers use the mobile app instead; portal accounts are separate and are created only by the super admin.

- Next.js (App Router) built as a **static export**: plain HTML/JS in `out/`, no Node server.
  It is meant for Azure Static Web Apps (free tier) but runs on any static host.
- shadcn/ui components in `src/components/ui`, styled by the design theme `zp-theme-v6-final.css`
  (copied unchanged into `src/app/globals.css`).
- All data comes from the API (`backend/`, routes under `/portal`).

## Run locally

```bash
cp .env.example .env.local     # points at http://localhost:3000
npm install
npm run dev -- -p 3001         # http://localhost:3001
```

Start the API first (see `backend/README.md`). The API's `PORTAL_URL` should be `http://localhost:3001`,
so the links in "set your password" emails open this app. With no SMTP configured, the API prints the
emails (and their links) to its log.

To make the first super admin on a new database:

```bash
cd ../backend && npm run create-super-admin -- you@example.org "Your Name"
```

## Build

```bash
NEXT_PUBLIC_API_URL=https://api.zeroplasticmovement.org npm run build   # output in out/
```

`NEXT_PUBLIC_API_URL` is baked in at build time and defaults to the live API.
`public/staticwebapp.config.json` sets security headers and the 404 page on Azure Static Web Apps.

## What's here (step 1)

| Route | Who | What |
|---|---|---|
| `/login` | everyone | Email + password sign-in. 5 wrong passwords lock the account for 15 minutes (API rule). |
| `/forgot-password` | everyone | Emails a reset link. Always answers the same way, so it can't reveal who has an account. |
| `/set-password?token=…` | everyone | Used by both the new-account email (link works 72 hours) and the reset email (60 minutes). |
| `/dashboard` | signed in | Placeholder until the dashboard step. |
| `/admin/users` | super admin | Create, edit, disable and re-enable portal accounts; assign National / District / Chapter roles; resend links. |

## Sessions

The access token (15 minutes) is kept only in memory. The refresh token (7 days) is kept in
`localStorage` so a page reload keeps you signed in; the API rotates it on every use and revokes it on
sign-out, on password change and when the account is disabled. The API is on a different domain, so an
httpOnly cookie isn't possible without an API change.
