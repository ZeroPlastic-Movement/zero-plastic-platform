# ZeroPlastic Backend

Backend API foundation for the ZeroPlastic Platform.

## Stack

- Node.js 22 LTS
- TypeScript
- Express.js
- dotenv, cors, helmet, morgan
- Prisma ORM (PostgreSQL 16, any provider)
- Runs as a Docker container on any host — see ../docs/DEPLOYMENT.md

## Getting Started

1. Copy the environment file and set `DATABASE_URL` to your PostgreSQL connection string (or run `docker compose up` for a local database and storage):

   ```bash
   cp .env.example .env
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Run in development mode:

   ```bash
   npm run dev
   ```

4. Build for production:

   ```bash
   npm run build
   ```

5. Start the production build:

   ```bash
   npm start
   ```

## Endpoints

Health: `GET /health`, `GET /db-health`.

**Volunteer app** (Bearer token from these routes):
- `POST /auth/email/request-code` `{ email }` sends a 6-digit code (60 s between codes, 5 an hour)
- `POST /auth/email/verify` `{ email, code }`
- `POST /auth/google` `{ idToken }`, `POST /auth/apple` `{ identityToken, name? }`
- All four return `{ user, tokens, isNewUser, needsDetails }`. New volunteers then call
  `POST /users/me/details` `{ name, phone, birthday, imageUrl? }` (name locks after this).
- `POST /auth/refresh`, `POST /auth/logout` `{ refreshToken }`, `GET /auth/me`
- `GET/PATCH /users/me`, `POST /media/upload-url`
- Clubs: `GET /districts`, `GET /clubs?type=&districtId=&q=` (active clubs only), `GET /clubs/:id`,
  `POST /clubs/:id/join` (district club: joins at once; university club: `{ faculty, studyYear, universityEmail? }`,
  sends a request), `GET /clubs/me/state` (NONE, ACTIVE, SUSPENDED, PENDING, REJECTED or REMOVED, with the reason),
  `GET /clubs/me` (My Club: info, leaders, stats), `DELETE /clubs/me/request`
- Projects: `GET /projects?when=UPCOMING|PAST&where=MY_CLUB|DISTRICT|ALL&districtId=&from=&to=&format=&q=`
  (approved and cancelled only; `hostedByOtherClub` flag), `GET /projects/:id`

**Web portal** (separate login and tokens; volunteer tokens are refused):
- `POST /portal/auth/login` `{ email, password }`, `/refresh`, `/logout`, `GET /portal/auth/me`
- `POST /portal/auth/forgot-password` `{ email }`, `POST /portal/auth/set-password` `{ token, password }`
- Super admin: `GET/POST /portal/admin/users`, `PATCH /portal/admin/users/:id`,
  `PUT /portal/admin/users/:id/roles`, `POST /portal/admin/users/:id/resend-link`
- Districts: `GET/POST /portal/districts`, `PATCH /portal/districts/:id` (create and rename: national team only)
- Chapters: `GET/POST /portal/clubs`, `GET/PATCH /portal/clubs/:id`, `POST /portal/clubs/:id/deactivate`
  `{ volunteers: KEEP|MOVE|LET_PICK, moveToClubId? }`, `POST .../activate`, `DELETE /portal/clubs/:id` `{ confirmName }`
- Chapter volunteers: `GET /portal/clubs/:id/volunteers?status=&q=&page=`, and on
  `/portal/clubs/:id/volunteers/:membershipId`: `approve`, `reject {reason}`, `suspend`, `activate`, `remove`,
  `move {toClubId}` (District Director only)
- Projects: `GET /portal/projects?tab=ALL|UPCOMING|LIVE|PAST|DRAFTS|WAITING&month=YYYY-MM&clubId=&districtId=&format=&q=&page=`
  (includes `waitingForReview` count), `POST /portal/projects` `{ clubId, ...fields }` (saves a draft, any fields),
  `GET/PATCH/DELETE /portal/projects/:id`, and on `/portal/projects/:id`: `submit` (all details filled in, 7+ days
  ahead), `withdraw`, `approve` and `reject {reason, note}` (District Director), `cancel {reason, note}`,
  `PUT .../rsvp-closed {closed}`. LIVE and COMPLETED come from the clock; District Directors never see drafts.
- Access follows portal roles: CLUB role = that chapter, DISTRICT role = every chapter in the district,
  NATIONAL role or super admin = everything.
- Super admin: volunteer admin routes under `/users` (list, search, suspend, activate, tier, delete)

First super admin: `npm run create-super-admin -- you@example.org "Your Name"`.

## Tests

`npm test` runs unit tests. Sign-in tests use a real database: point `TEST_DATABASE_URL` at an
empty PostgreSQL database, run `npx prisma migrate deploy` against it, then `npm test`
(CI does this automatically).

## Project Structure

```
backend/
  prisma/
    schema.prisma   # Prisma schema (datasource + generator, no models yet)
  src/
    app.ts          # Express app configuration
    server.ts       # Server entry point
    routes/         # Route definitions
    middleware/      # Custom middleware
    config/          # Configuration (env, prisma client, etc.)
```
