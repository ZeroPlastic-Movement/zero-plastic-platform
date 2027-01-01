# Backend plan v2, built from the design handoff

Status: **proposal for review**. Nothing here is migrated yet. (Replaces the earlier
VOLUNTEER-PROJECT-ACTIVITY-PLAN.md, which was written before the design was available.)

Sources (design handoff v2, Dec 2026): `zp-volunteer-journeys-v2`, `zp-chapter-leader-journeys-v2`,
`zp-district-director-journeys-v1`, `README-zp-handoff-v2`. Where this plan and a journey doc
disagree, the journey doc wins for behaviour. Rules decided after the handoff are in
[DECISIONS.md](DECISIONS.md), which wins over both.

## 1. Products and roles

| Product | Users | Notes |
|---|---|---|
| Volunteer mobile app (80 screens) | Volunteers | Tabs: Home, Projects, Club, Gems, Profile. Push notifications. |
| Web portal (60 screens + District Director screens) | Chapter leaders, District Directors (national later) | Next.js + shadcn/ui + Tailwind v4. Email and in-app notifications, no push. |

**Two separate account systems** (decided 2026-12-19):

- **Volunteer accounts** (mobile app): self sign-up with Apple, Google or email code.
- **Portal accounts** (web portal): created only by the **super admin**. Separate login, separate table,
  separate tokens. A portal account can optionally be linked to a volunteer account (so a co-leader's
  volunteer points/profile can be shown), but signing in to one never signs in to the other.

Roles are scoped, not global:

- **Super admin** (portal): creates portal accounts, districts and clubs, and assigns portal roles.

- **Volunteer**: belongs to exactly one club (chapter) at a time.
- **Chapter leader**: the club admin plus co-leaders (free-text role, e.g. "Vice president"), picked from the club's volunteers or invited by email. Sees only their own club.
- **District Director (DD)**: a district team, all with equal access (free-text position). Sees every chapter in one district. Reviews projects and reports, and creates or deactivates chapters.
- **National team**: sets club type and district (locked for leaders). Later.

"Club" and "chapter" mean the same thing. In the API and UI, always say "Volunteers", never "members".

## 2. Core flows the backend must enforce

**Onboarding.** Sign in with Apple, Google or a 6-digit email code. New users give their name (locked
after sign-up because it prints on the certificate), mobile and birthday, plus an optional photo. Then they pick a volunteer type:
District (joins instantly), University (sends a join request; leaders approve, or reject with a reason; no
app access while pending) or Independent (coming soon). Location permission is asked once.

**Project lifecycle.**
`DRAFT → PENDING_REVIEW → APPROVED → LIVE → COMPLETED`, with these side exits:
`REJECTED` (DD gives a reason and note; the leader revises and resubmits), `WITHDRAWN` (by the leader, while pending) and
`CANCELLED` (by the leader, after approval, with a reason and a note to RSVP'd volunteers; can't be undone).
- Must be submitted at least 7 days before the event date (since 1 Jan 2027 later is allowed and costs rating marks, see DECISIONS.md).
- Approved and completed projects can't be edited.
- If the event date passes while still pending, the project stays pending, Approve is disabled and the DD gets reminder emails.
- Approval makes the project visible in the volunteer app. LIVE and COMPLETED follow the clock (scheduled job).

**RSVP.** "I'm going" or "Can't go" (optional reason to the leader), until the start time. No participant
cap; the leader can close RSVP manually. For online projects, the meeting link stays hidden until RSVP, and "Join now"
unlocks 15 minutes before the start. Volunteers can RSVP to other clubs' projects ("Hosted by").

**Event day (in person).** Check-in works only inside the project's radius (25 to 400 m, with GPS checked on
the server against the project pin). Check-out works any time; an early check-out asks to confirm. If a volunteer forgets to check
out, the system checks them out at the end time. With weak GPS, the leader can mark them as here. A volunteer who never checks
in is Missed. Attendance statuses: Attended, Left early, No-show. Online projects have no check-in.

**After the project.** The volunteer gives a star rating and an optional comment (once). Points show as
**Pending** ("possible points") until the report is approved.

**Report.** Due 7 days after the project (overdue reports can still be sent). One page with 8 sections:
Attendance (from check-ins, with Fix attendance and a reason), Waste collected, Spending (plus a budget file in
Word, PDF or Excel), Awareness, Links, Photos, Summary, and Volunteer feedback (the leader highlights quotes).
States: `DUE → (OVERDUE) → WAITING_FOR_REVIEW → NEEDS_CHANGES ↔ resubmitted → APPROVED`.
The DD comments per section and can't edit numbers. **Approving releases points** to volunteers who attended.

**Points and levels.** 500 points unlocks a PDF certificate (shown in a popup once, downloadable any time).
1,000 is Hero, 2,000 Super Hero, and 3,000 Legendary (5,000 Titan and 7,000 Platinum were added later, see `DECISIONS.md`). Points are based on time spent. History is grouped by
month, showing Pending and then Added. Points and gems stay when a volunteer switches club.

**Gems (Kindness Quest).** A volunteer submits a claim with the required fields, 1 to 10 photos and an optional
location, and can't edit it after sending. A chapter leader reviews claims one by one and grants 1 to 5 gems, or rejects
with a preset reason. "Photos don't show the act" and "Other" allow a resubmit; "Already claimed
before" and "Not an act of kindness" are final. A leader can later change the gems on a granted claim, with
a reason (the volunteer sees only the new number). DDs can only view.

**Club membership.** Volunteers switch club from Profile (instant). Leaders can suspend a volunteer (view-only app, no end
date) or remove them (the volunteer picks a new club on next login; points and gems are kept). A DD can also move
a volunteer and assign core leaders. Account deletion is permanent.

**Chapters (DD).** Create a chapter (details and type, then optional email invites that expire after 7 days).
Deactivate it (hidden from sign-up, can't create projects; the DD chooses whether to keep volunteers paused, move
them all, or let each one pick). Delete only works if the chapter has no projects. If a university chapter has no
President, volunteer approvals go to the DD.

**Notifications.** An in-app list for everyone, push for volunteers, and email for leaders and DDs.
Club-level and district-level switches decide which alerts exist; each person picks their own channel.
The "Cancellations" push is always on for volunteers.

**Dashboards.** Month-filtered metrics (projects, hours, new volunteers, plastic collected, turnout),
engagement buckets (Active ≤ 30 days, Slowing 31 to 60, Inactive 60+), gem activity buckets
(Collecting ≤ 3 months, Quiet 3 to 12, Stopped > 12), "needs attention" strips, and exports.

## 3. Data model (Prisma sketch)

```prisma
// ---- portal accounts (separate login, created by super admin) ----
model PortalUser       { id, email (unique), name, passwordHash, status ACTIVE|DISABLED, isSuperAdmin,
                         linkedVolunteerId?, lastLoginAt, createdById }
model PortalRole       { portalUserId, scope CLUB|DISTRICT|NATIONAL, clubId?, districtId?, title (free text), isClubAdmin }
model PortalSession    { portalUserId, refreshTokenHash, expiresAt }   // own JWT secret/audience

// ---- volunteer accounts (mobile app) ----
model User             { id, email (unique), phone, name (locked), birthday, photoUrl, status, deletedAt }
model AuthIdentity     { userId, provider APPLE|GOOGLE|EMAIL, providerUserId }
model EmailCode        { email, codeHash, expiresAt, attempts }             // 6-digit sign-in code
model District         { id, name (national-set), about, coverUrl, contacts }
model Club             { id, districtId, type DISTRICT|UNIVERSITY, name, university?, about, coverUrl,
                         contactEmail, contactPhone, status ACTIVE|DEACTIVATED, notificationSettings JSON }
model ClubVolunteer    { clubId, userId, status PENDING|ACTIVE|REJECTED|SUSPENDED|REMOVED,
                         faculty?, year?, universityEmail?, rejectReason?, joinedAt, decidedById }

// ---- projects ----
model Project          { id, clubId, title, description, coverUrl, format IN_PERSON|ONLINE, sdgGoals[],
                         startAt, durationMinutes, locationName, lat, lng, checkInRadiusM (25..400),
                         meetingUrl?, expectedParticipants, rsvpClosed, status, lastSavedStep,
                         submittedAt, cancelReason?, cancelNote? }
model ProjectPartner   { projectId, name, logoUrl? }
model ProjectDocument  { projectId, storageKey, url, fileName }
model ProjectReview    { projectId, reviewerId, decision APPROVED|REJECTED, reason?, note?, createdAt }
model ProjectEvent     { projectId, actorId, type, data JSON, createdAt }    // the History card

// ---- participation ----
model Rsvp             { projectId, userId, status GOING|CANT_GO, cantGoReason?, updatedAt }
model Attendance       { projectId, userId, checkedInAt, checkInLat/Lng, checkedOutAt,
                         checkOutType NORMAL|EARLY|AUTO, markedByLeader, status ATTENDED|LEFT_EARLY|NO_SHOW,
                         minutes, fixedById?, fixReason? }
model Feedback         { projectId, userId, rating 1..5, comment?, highlighted }

// ---- reports ----
model ProjectReport    { projectId (unique), status, dueAt, submittedAt, wasteCollectedKg, wasteBreakdown JSON,
                         spendingAmount, budgetFileUrl?, awareness JSON, links JSON, summary, approvedAt, approvedById }
model ReportPhoto      { reportId, storageKey, url, sortOrder }             // the ~10 photos per project
model ReportComment    { reportId, section, reviewerId, body, round, createdAt }

// ---- rewards ----
model PointsEntry      { userId, projectId, points, status PENDING|ADDED|REVERSED, createdAt, addedAt }
model Certificate      { userId, issuedAt, pdfUrl }
model GemClaim         { id, userId, clubId, title, description, happenedAt, location?, status WAITING|APPROVED|REJECTED,
                         gems (1..5)?, rejectReason?, rejectNote?, canResubmit, resubmittedFromId?, reviewedById }
model GemClaimPhoto    { claimId, storageKey, url }                         // 1..10 per claim
model GemEdit          { claimId, oldGems, newGems, reason, editedById }

// ---- notifications ----
model Notification     { userId, type, title, body, link, readAt, createdAt }
model PushToken        { userId, platform, token }
model NotificationPref { userId, type, push, email, inApp }
```

The existing `Profile`, `UserTier` (ROOKIE..CHAMPION), `Achievement`, `Role`/`Permission` and
phone-OTP tables don't match the design. The first migration replaces them with the models above
(they hold no production data yet; confirm before dropping them).

## 4. Storage estimate update

The design adds photos that the first estimate didn't include: **gem claims** (1 to 10 photos each) and
**report photos**. Assuming 15,000 volunteers in 2027, each sending about 2 claims a year with 3 photos at
about 300 KB, that's roughly 27 GB a year extra. On Cloudflare R2 that comes to about $0.50 a month, so it stays
cheap, but the app must compress photos before upload.

## 5. Background jobs

- Project status clock: APPROVED → LIVE at the start, LIVE → COMPLETED at the end, auto check-out at the end, and marking volunteers as Missed.
- Report due and overdue flags (7 days after the project).
- Reminder emails: DD reviews still pending after the event date, and invitation expiry (7 days).
- Certificate PDF generation at 500 points.
- Engagement and gem-activity buckets (nightly).

## 6. Build order

Done so far: auth rework (step 1 sign-in part) and clubs/districts/membership (step 2) in PR 2; projects with the
District Director review step (step 3, without RSVP and notifications) in its own PR on top of PR 2.

1. **Auth rework**: volunteer sign-in (Apple, Google, email code), user details, club join; separate portal login with super-admin account management.
2. **Clubs and districts**: leaders, co-leaders, invites, club settings.
3. **Projects**: create, draft and submit; DD review; cancel and withdraw; media and documents.
4. **RSVP and event day**: geofenced check-in and check-out, auto check-out, leader mark-as-here.
5. **Reports and review**, then **points, levels and certificate**.
6. **Gems**.
7. **Notifications** (in-app, push and email), then dashboards and exports.

## 7. Decisions (all confirmed by Nish on 2026-12-19; bracketed defaults were accepted)

1. **Sign-in method.** The design uses Apple, Google and email codes. The current code uses
   phone SMS codes and passwords. [Switch to the design and drop SMS login, which also removes most of the Twilio cost.]
2. **Points formula.** The design says points use time spent. [10 points per hour attended,
   counted in 15-minute steps. So a 3-hour project gives 30 points, and the 500-point certificate takes about 50 hours.]
3. **Switching to a university club.** The design says switching is instant, but joining a
   university club at sign-up needs approval. [Switching into a university club also needs approval.]
4. **Leaders on the web portal.** DECIDED (Nish, 2026-12-19): the web portal has its **own
   separate login**, not the volunteer app account. Portal access is created by the super admin.
   [Portal sign-in is email + password with a reset link. The design's in-portal "invite leader",
   "add co-leader" and "invite District team member" actions only work for users who already have a portal account.]
5. **DD open points.** [Invites expire after 7 days. A deactivated chapter's upcoming projects are
   cancelled with a notice. Moving a volunteer cancels their upcoming RSVPs. No "nudge leader" in v1.]

## 8. Pending requirements (recorded, not built)

### 8.1 District Director suspends a project — APPROVED AND BUILT (21 Dec 2026)

Requested by Nish on 20 Dec 2026; details confirmed by Nish on 21 Dec 2026 (see "Confirmed by Nish"
below) and built.

**Why.** A project, finished or not, may later turn out to be unethical or fake, for example set up to
mislead the movement and earn volunteer marks (volunteer points = volunteer hours).

**Rule.**
- The District Director of the project's district can **suspend** a project at any stage, including
  after it is completed and its report is approved. (Nish's words use both "cancel" and "suspend";
  this is a separate state from the leader's existing `CANCELLED`, so it is called **Suspended**.)
- A suspended project is **never deleted**. It stays on record everywhere it appeared: the project page,
  every Volunteer's profile and history, the chapter (club) profile, dashboards, reports and exports.
- Everywhere it appears it is shown **in red and labelled "Suspended"**.
- **Volunteer marks are taken back**: each Volunteer loses exactly the volunteer points (marks) they
  earned **from that project only**. Points from other projects are not touched. Their total goes down
  by that amount.

**Confirmed by Nish (21 Dec 2026).** Who: District Directors and above (detail 1). Bonus points for
the project are taken back too (detail 4). The certificate is withdrawn while the Volunteer is under
500 and comes back by itself at 500 (detail 5). A suspension can be lifted by a District Director or
above, with a reason, and the points come back (detail 8). The other details were built as proposed.

**Details as built.**
1. Who: the project's District Director; for national projects, its assigned District Directors; the
   national team and super admin can too. Chapter leaders cannot.
2. A reason is required and is kept with the project (who suspended it and when). The permanent audit
   log records the suspension and every points change it makes.
3. How marks are taken back: each Volunteer's points entries for that project are marked reversed (not
   deleted), so the history shows "+30 Clean-up" and then "−30 Clean-up (project suspended)" in red.
   Pending points that were not yet added are simply dropped.
4. Also reversed: manual (bonus) points given for that project and committee points for online
   projects. Gems are not affected (gems are separate from volunteer marks).
5. Certificates and levels follow the new total. A certificate already issued is withdrawn (not
   downloadable) while the Volunteer is under 500 points, and comes back at 500 with the same number.
6. The Volunteers who took part and the chapter's leaders get a notification with the reason.
7. Upcoming suspended projects disappear from Discover; RSVPs are cancelled.
8. A suspension can be lifted by a District Director or above (with a reason), which gives the marks
   back. Manual points that were waiting for approval go back to waiting.
9. The project counts as suspended, not completed, in chapter and district numbers (hours, projects,
   plastic), and Volunteer of the month and letters ignore it.

### 8.2 Compulsory meeting attendance (Exco and Coordinators) — APPROVED AND BUILT (20 Dec 2026)

Requested 20 Dec 2026. Screens and the proposed details below were approved as shown and built
(see DECISIONS.md).

**The two meetings (both compulsory).**

| Meeting | Day | Who must attend | Who records attendance |
|---|---|---|---|
| **Exco meeting** | Saturday | Every chapter's leaders. The **President** must attend; if the President can't, a **representative** attends in their place. Other Exco/board positions (Secretary, etc.) are recorded too. | The chapter's **Coordinator**, or anyone above: District Director, national team, super admin. A Coordinator records only the chapters they coordinate. |
| **Coordinators meeting** | Sunday | Every **Coordinator** in the district. | A **District Director** of that district (any one of the district team), or national team / super admin. |

**How recording works (portal).**
1. Portal menu, Volunteers section: **Meetings**. Two tabs: *Exco meetings* and *Coordinators meetings*.
2. "Record attendance" opens the meeting for a date (defaults to the latest Saturday or Sunday). One
   meeting record per district per date per type; it is created the first time someone records it.
3. **Exco meeting:** pick the **chapter**. The page lists that chapter's current-term Exco/board
   (from `club_positions`) with a Present tick each. If the President is not ticked, "Who replaced the
   President?" appears: pick any Volunteer of the chapter (Exco or not). Save.
4. The chapter's result is worked out, not typed:
   - **Present**: the President attended.
   - **Represented**: the President was absent and a representative attended.
   - **Absent**: nobody from the chapter attended.
5. **Coordinators meeting:** one list of the district's Coordinators, each Present or Absent. Save.

**What is shown.**
- **Per chapter** (chapter page > Meetings tab, and the Meetings page filtered by chapter): meetings
  held, Present, Represented, Absent, attendance rate; a dated history with who attended and who
  replaced the President; a per-person table (position, meetings attended of meetings held, times stood
  in for the President).
- **Per person:** each Exco member's and representative's attendance is stored against that person and
  that chapter, so it stays correct if they later move chapter or change position.
- **Coordinators:** per Coordinator, meetings attended / missed, with history.
- **District overview** (DD): the latest meeting's chapters by status, and chapters or Coordinators who
  missed 2 meetings in a row highlighted.

**Proposed details (Claude's suggestions, for Nish to confirm or change).**
1. Meetings are **per district** (each district's DD team runs its own Saturday and Sunday meetings).
   The district club's leaders attend like any chapter.
2. A third status **Excused** (absent with apologies, reason required) counts as absent in the rate
   but is shown separately.
3. A record can be corrected by whoever saved it for 7 days; after that only a District Director or
   above can change it. Every save and change goes into the permanent audit log.
4. No volunteer points or gems are given for attending these meetings (points come only from
   approved in-person projects).
5. The chapter's President and Coordinator get an in-app notification when the chapter is marked
   Absent; the District Directors see chapters absent 2+ weeks in a row on their dashboard.
6. Attendance is portal-only in v1; it is not shown in the Volunteer app.

**Data sketch.** `meetings` (id, districtId, type EXCO|COORDINATORS, date, createdById),
`meeting_club_attendance` (meetingId, clubId, status, representativeUserId, recordedById, note),
`meeting_person_attendance` (meetingId, clubId?, userId or portalUserId, positionTitle at the time,
present, role PRESIDENT|EXCO|REPRESENTATIVE|COORDINATOR). Unique on (districtId, type, date) and
(meetingId, clubId).

### 8.4 Trail projects: different check-in and check-out points — APPROVED AND BUILT (21 Dec 2026)

Requested by Nish on 20 Dec 2026 for projects like the Zero Plastic Trail (start at A, walk to B).
The plan posted on 20 Dec was approved on 21 Dec 2026 and built as follows (rules in DECISIONS.md).

1. Creating a project asks "Do Volunteers check out at a different place from where they check in?"
   (No by default). If Yes, the leader sets a finish point with a radius; online projects can't use it.
2. Check-in at the start (the project location and its extra check-in sites), from 30 minutes before.
3. Check-out only within the finish point's radius; the app shows "Head to the finish" with a map link.
4. Points from check-in to check-out, 10 points an hour in 15-minute steps.
5. Forgot to check out, or the phone died: no points until a leader marks them finished (Fix attendance,
   reason required, audit log).
6. Checking out at the start is blocked with a clear message; the leader's Fix attendance overrides.

### 8.3 Social media auto-publishing — PHASE 2, DO NOT BUILD YET

Requested by Nish on 20 Dec 2026 as a **Phase 2** item. Recorded in the specification only; **do not
build in Phase 1.** Nish will provide the API access when Phase 2 starts.

**Rule.**
- After a chapter submits its project report (photos, summary and the other sections), the report has
  a **Social media** section: a post caption for the project and the photos to post.
- When the District Director **approves the report**, the post is **published automatically** to the
  movement's social media pages: **Facebook, LinkedIn and Instagram** (2 to 3 pages in total).

**To decide when Phase 2 starts (Claude's notes).**
1. Who writes the caption: the chapter leader in the report (a draft suggested from the summary), and
   whether the District Director can edit it before approving.
2. Which photos: the leader picks from the report photos (Instagram allows up to 10 per post; photos of
   minors may need consent).
3. Which pages: the movement's central pages only, or also each chapter's own pages.
4. Access: a Meta app with a Facebook Page and an Instagram Business account linked to it, and a
   LinkedIn organisation page with Community Management API access. Tokens are kept as server
   secrets, never in chat.
5. If posting fails (expired token, rejected image), the report stays approved and the post can be
   retried from the portal; each post's link is saved on the project.
6. Plastic amounts are never shown to Volunteers; decide whether they may appear in public posts.
