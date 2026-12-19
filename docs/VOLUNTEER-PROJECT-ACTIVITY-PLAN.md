# Plan: Volunteers, Projects and Activities (next modules)

Status: **proposal for review** — nothing here is migrated yet.

## Targets this has to handle

| Item | 2027 | By end of 2028 |
|---|---|---|
| App installs | ~10,000 / year | |
| Volunteer profiles (with photo) | ~15,000 | ~50,000 |
| Projects | ~254 / year | ~500 |
| Project media | ~10 photos + 1 flyer each | ~5,500 files |
| Activity records | text only, no photos | a few hundred thousand rows |

This is small for PostgreSQL. The database stays at a few GB; files (~25–35 GB) live in
S3-compatible object storage, never in the database or on the app server's disk.

## Hosting shape (cloud-portable)

```
 Mobile app ──HTTPS──▶  API container (Docker, this repo's backend/)  ──▶  PostgreSQL (managed)
     │                                │
     └──PUT photo (presigned URL)──▶  S3-compatible bucket (Cloudflare R2 / S3 / GCS / MinIO)
```

- **API**: one Docker image (`backend/Dockerfile`). Runs on Azure App Service today; the same
  image runs on Google Cloud Run or AWS App Runner/ECS. Migrations run on container start.
- **Database**: any managed PostgreSQL 16 (Azure Flexible Server, Cloud SQL, RDS). Move by
  `pg_dump`/`pg_restore` and changing `DATABASE_URL`.
- **Files**: `STORAGE_*` env vars point at any S3-compatible bucket. Moving = copy the bucket
  (e.g. `rclone sync`) and change env vars. Stored URLs use `STORAGE_PUBLIC_URL`, so put a
  custom domain (e.g. `media.<your-domain>`) in front of the bucket and URLs never change.
- **Uploads**: app calls `POST /media/upload-url` → gets a 10-minute presigned URL → uploads the
  file directly to the bucket → saves the returned `publicUrl` on the record. The app should
  compress photos before upload (target ≤ 300 KB, max 1600 px); server limit is 5 MB.
- **Local dev**: `docker compose up` gives API + Postgres + MinIO.

## Data model (Prisma sketch)

Volunteers reuse the existing `User` (login) + `Profile` (public profile). We extend
`Profile` rather than adding a separate Volunteer table, so every app user is a volunteer.

```prisma
enum Gender { MALE FEMALE OTHER PREFER_NOT_TO_SAY }
enum ProjectStatus { DRAFT PUBLISHED ONGOING COMPLETED CANCELLED }
enum ProjectMediaType { PHOTO FLYER }
enum ParticipationStatus { REGISTERED ATTENDED NO_SHOW CANCELLED }
enum ActivityStatus { SUBMITTED APPROVED REJECTED }

// --- additions to existing Profile ---
model Profile {
  // ...existing fields (name, bio, imageUrl = profile photo, tier)
  dateOfBirth  DateTime?  @db.Date
  gender       Gender?
  district     String?          // Sri Lanka district; could become a lookup table
  city         String?
  institution  String?          // school / university / company
  emergencyContactName  String?
  emergencyContactPhone String?
  consentAt    DateTime?        // when they accepted terms / data-use consent
  totalHours   Decimal  @default(0) @db.Decimal(8, 2)   // cached from approved activities
}

model Project {
  id           String        @id @default(uuid()) @db.Uuid
  code         String        @unique          // e.g. ZP-2027-001
  title        String
  description  String?
  category     String?                         // beach clean-up, school talk, etc.
  status       ProjectStatus @default(DRAFT)
  startDate    DateTime
  endDate      DateTime?
  locationName String?
  district     String?
  latitude     Decimal?      @db.Decimal(9, 6)
  longitude    Decimal?      @db.Decimal(9, 6)
  volunteerCap Int?
  clubId       String?       @db.Uuid          // links to Club once M0.4 lands
  createdById  String        @db.Uuid
  createdAt    DateTime      @default(now())
  updatedAt    DateTime      @updatedAt
  deletedAt    DateTime?

  media          ProjectMedia[]
  participants   ProjectParticipant[]
  activities     VolunteerActivity[]

  @@index([status, startDate])
  @@index([district])
  @@map("projects")
}

model ProjectMedia {
  id         String           @id @default(uuid()) @db.Uuid
  projectId  String           @db.Uuid
  type       ProjectMediaType                  // ~10 PHOTO + 1 FLYER per project
  storageKey String                            // e.g. project-photos/<uuid>.jpg
  url        String
  caption    String?
  sortOrder  Int              @default(0)
  createdAt  DateTime         @default(now())

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@index([projectId, type])
  @@map("project_media")
}

model ProjectParticipant {                     // volunteer signs up for a project
  id         String              @id @default(uuid()) @db.Uuid
  projectId  String              @db.Uuid
  userId     String              @db.Uuid
  status     ParticipationStatus @default(REGISTERED)
  createdAt  DateTime            @default(now())

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@unique([projectId, userId])
  @@index([userId])
  @@map("project_participants")
}

model ActivityType {                          // admin-managed list, not an enum
  id          String  @id @default(uuid()) @db.Uuid
  key         String  @unique                 // e.g. CLEANUP, AWARENESS, SORTING
  name        String
  unit        String?                         // e.g. "kg", "bags", "people reached"
  isActive    Boolean @default(true)

  activities VolunteerActivity[]
  @@map("activity_types")
}

model VolunteerActivity {                     // what volunteers record (no photos)
  id             String         @id @default(uuid()) @db.Uuid
  userId         String         @db.Uuid
  projectId      String?        @db.Uuid      // optional: activity outside a project
  activityTypeId String         @db.Uuid
  activityDate   DateTime       @db.Date
  hours          Decimal        @db.Decimal(5, 2)
  quantity       Decimal?       @db.Decimal(10, 2)   // in ActivityType.unit
  description    String?
  status         ActivityStatus @default(SUBMITTED)
  reviewedById   String?        @db.Uuid
  reviewedAt     DateTime?
  createdAt      DateTime       @default(now())
  updatedAt      DateTime       @updatedAt

  project      Project?     @relation(fields: [projectId], references: [id])
  activityType ActivityType @relation(fields: [activityTypeId], references: [id])

  @@index([userId, activityDate])
  @@index([projectId])
  @@index([status])
  @@map("volunteer_activities")
}
```

## API endpoints (first cut)

| Endpoint | Who | Purpose |
|---|---|---|
| `POST /media/upload-url` | signed-in | presigned upload for profile photo / project photo / flyer (**done on this branch**) |
| `PATCH /users/me` | volunteer | update profile incl. photo URL and new fields |
| `GET /projects` | anyone signed-in | list published projects (filter by district, date, status) |
| `GET /projects/:id` | signed-in | project with photos and flyer |
| `POST /projects`, `PATCH /projects/:id` | project admin | create/edit project |
| `POST /projects/:id/media`, `DELETE /projects/:id/media/:mediaId` | project admin | attach/remove photos and flyer (max 10 photos + 1 flyer) |
| `POST /projects/:id/join`, `DELETE /projects/:id/join` | volunteer | sign up / withdraw |
| `GET /activity-types` | signed-in | list for the activity form |
| `POST /activities`, `GET /activities/me` | volunteer | record and view own activities |
| `GET /activities?status=SUBMITTED`, `POST /activities/:id/approve\|reject` | project admin | review activities; approval updates `Profile.totalHours` |

## Open questions for Nish

1. Which volunteer details are required at sign-up? (Sketch above guesses DOB, gender,
   district, institution, emergency contact, consent.) Is NIC number needed?
2. Do activities need approval by a coordinator, or count as soon as a volunteer submits?
3. What activity types do you record today, and with what units (kg collected, bags, people reached)?
4. Should volunteers see each other's profiles, or only their own plus a leaderboard?
5. Is the back-office for staff (creating the 254 projects) a web admin screen, or done in the same app?

## Suggested build order

1. **M0.4 Club** (already planned in `docs/RESUME-WORK-GUIDE.md`)
2. **M0.5 Volunteer profile fields** + photo upload wiring
3. **M0.6 Projects + media**
4. **M0.7 Activities + approval**
5. Integration, then the mobile/web frontends
