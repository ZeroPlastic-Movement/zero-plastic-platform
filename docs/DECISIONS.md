# Product decisions log

Rules confirmed by the product owner after the design handoff. The journey docs and
`BACKEND-PLAN-FROM-DESIGN.md` describe the original design; **where they differ, this log wins**.
Each entry names where the rule is enforced and the test that covers it, so a change to a rule
means changing code, test and this log together.

Terms: "club" and "chapter" mean the same thing. Always say "Volunteers", never "members".

## Roles and access

| Role | Who makes it | Can do | Code |
|---|---|---|---|
| Super admin | setup script | everything; creates portal accounts; approves registrations | `portalAdminService`, `registrationService` |
| National team | super admin | sees every district and chapter | `portalAccess.ts` |
| District Director (DD) | super admin | one district: reviews projects, reports, partners, points > 100; blacklists | `portalAccess.ts`, `projectAccess.ts` |
| Coordinator | super admin | full leader access to one or more chapters; ranks above President; approves the chapter's push messages; awards manual points; appoints Exco/board | `PortalRole.isCoordinator` |
| Advisor | super admin | university clubs only: a lecturer or similar from the university with the **same access as the Coordinator**, for that club only | `PortalRole.isAdvisor`, `COORDINATOR_ACCESS` |
| President (club admin) | super admin | runs one chapter; manages co-leaders; registers partners | `PortalRole.isClubAdmin` |
| Co-leader | President | helps run one chapter | `PortalRole` scope CLUB |
| Project head | super admin | one national project only | `PortalRoleScope.PROJECT` |
| Exco/board position | Coordinator and above; a university club's President for that club | shown in the app; **no portal access** | `club_positions` |

- Portal and volunteer app have **separate logins**. Portal accounts are only ever created by the
  super admin, either directly or by approving a registration (below).
- Only the Coordinator, Advisor, President and co-leaders of a chapter get portal access.
- **Club advisors (24 Dec 2026).** The super admin appoints a club's Coordinator and Advisor at the top of
  the portal's Exco and board page: pick a portal account or a Volunteer of any club, or type in someone new
  (a portal account is created and a set-password link emailed). It never changes their own club or student
  verification, so an advisor can stay in their district club. An Advisor also approves push messages, but
  isn't on the Sunday Coordinators meeting list, and never gets a district club's reach over other chapters.
  Volunteers see the Advisor's name and contact with the club's leaders in the app. Test: `advisors.db.test.ts`.

## Districts and chapters (decided 20 Dec 2026)

- Districts are Sri Lanka's **25 administrative districts**. Migration `20261220090000_sri_lanka_districts`.
- Each district has **one district club** ("Colombo District Club"), created with the district. It is a
  full chapter for people who are not at university (school leavers, professionals, corporate
  employees), with its own Exco/board. Volunteers can join it at once; leaders can be appointed later.
- The district club's President or Coordinator also **runs every other chapter in its district**
  (`districtClubReach`, `managedClubIds`). Only the district's first district club has this reach.
  Test: `pointsSites.db.test.ts`.
- University chapters sit under the district of the main campus. 47 were created for the state
  universities and recognised degree-awarding institutes. Migration `20261220100000_university_chapters`.
- The Institute of Technology, University of Moratuwa (**ITUM**) has its own club, separate from the
  University of Moratuwa club: Colombo District, email domain `itum.mrt.ac.lk`, logo in
  `portal/public/clubs/`. Migration `20261223090000_itum_club`.
- Anyone may join any kind of club (27 Dec 2026, see "School clubs, independent Volunteers and changing club"). Volunteer types: University
  student, Professional, Corporate employee (company name), Other. Test: `partners.db.test.ts`.
- A deactivated chapter's upcoming projects are cancelled; moving a Volunteer cancels their RSVPs.

## Points

- Projects created from 25 Dec 2026: 1 mark a minute plus committee marks, see "Marks scheme" at the end of this log.
- Projects created before that: 10 points per hour attended, counted in 15-minute steps. Points stay Pending until the report is approved.
- A project may have **fixed points** per attending Volunteer instead: the President may suggest a number,
  the DD sets or changes it on approval. Test: `pointsSites.db.test.ts`.
- **Manual points**: Coordinator and above (not President), with a reason, no cap. An award over 100
  waits for DD approval on the Points approvals list. Test: `committee.db.test.ts`.
- **Manual points without a club** (founder, 27 Dec 2026, "all the features are available for anyone"): the head office (national
  team and super admins) gives them from Volunteers ("Give points" on the row), with the same project, date and reason. It is
  above the District Directors, so any amount is added at once. `clubId` is null. Test: `schoolClubs.db.test.ts`.
- **Deleting manual points** (founder, 25 Dec 2026): super admin only, with a reason, from the Volunteer's points
  history (`POST /portal/bonus-points/:id/delete`). The total, level, certificate (withdrawn under 500), letters and
  leaderboards follow at once and the Volunteer is told. The row stays as `DELETED` and the audit log has who and why.
- Certificate at 500 points uses the official template.

## Projects

- States: Draft, Pending review, Approved, Rejected, Live, Completed, Cancelled. Reviewed by the DD.
- Several check-in sites per project; the nearest site within its radius wins.
- **National projects** (product owner, 22 Dec 2026): organised by **ZeroPlastic National Movement**, an organiser
  name and not a chapter: nobody joins it, Volunteers stay in their own chapter, and it's never in chapter
  rankings. "Who is organising this?" is the first question on the portal's Create project page; only the super
  admin and the national team can choose the national organiser.
  - The super admin or national team **publishes directly** (submit = publish). When a project head sends it, the
    national team approves. The national team also sets the points, approves the final report and target changes.
  - Assigned districts are optional. Their District Directors see the project, help on the ground, approve its
    partners and can suspend it, but no longer approve the project or its report.
  - Every Volunteer in every university and district sees it under their club, and is told when it goes live.
  - The 7-days-ahead rule still applies. Test: `national.db.test.ts`.
- Organizing committee: roles with a contact number (defaults to the Volunteer's phone, editable), kept as history.

## Exco/board and discipline

- Terms run January to December and are named by the year ("2027"). Coordinator and above appoint,
  suspend and remove. Positions show in the app with history. Test: `positions.db.test.ts` (also blacklist).
- **University Presidents appoint too** (founder, 26 Dec 2026): in their own university club only. They can remove an
  active position they appointed themselves; suspending, renaming and other people's appointments stay with the
  Coordinator and above. The Appoint window lists the usual titles plus **Other** for a typed title, for Exco and board.
- **Removing a position deletes it** (founder, 28 Dec 2026): it leaves the Exco and board page and the Volunteer's
  profile for good, and can be appointed again. The audit log keeps who removed it, which position and why. Positions
  that end because the Volunteer changes club or is blacklisted leave the page too, but stay in their history as "Ended".
- **Title card** (founder, 27 Dec 2026, "design 3"): a Volunteer's Exco and board titles show on a dark card near the top of
  their own profile in the app, the profile people they've met see, and the profile they share. It holds the titles of the
  running term that aren't suspended, Exco before board. Past titles stay in the Positions list; next term's titles move to
  the card on 1 January.
- **Blacklist** (DD and above): removes the Volunteer from the chapter, cancels RSVPs, blocks joining,
  RSVPs and app sign-in. Only DD and above can lift it.

## Messages

- Chapters message only their own Volunteers (all, or those going to a project). No cross-chapter messages.
- In-app messages send at once. Push needs the chapter Coordinator's approval, or the super admin's when
  the chapter has no Coordinator. Test: `messages.db.test.ts`.
- **Messages to every Volunteer (25 Dec 2026).** Super admins only, checked by the API (`/portal/admin/messages`),
  on the "All Volunteers" tab of the portal's Messages page. It shows in every active Volunteer's app list and as a
  phone alert on every phone signed in to the app. The sender sees how many people it reaches and confirms, because
  it can't be taken back. Sent from "ZeroPlastic National Movement". Volunteers can switch these phone alerts off in
  the app (its own switch, on by default); the message still shows in their list. Test: `movementMessages.db.test.ts`.

## Partners

- Registry of partners (organisation, address, contact person, email, mobile, optional logo).
  President and above register and edit; **every new partner and every change needs DD approval**.
  While an edit waits, the last approved details stay in use.
- Linking a partner to a project needs a contribution (type, description, optional LKR amount) and its own
  DD approval before it shows in the app. Test: `partners.db.test.ts`.

## Leader self-registration (decided 20 Dec 2026)

- The super admin makes a **private sign-up link** (named, works 3 to 90 days, can be turned off; stored
  hashed and shown in full only once) and shares it by WhatsApp or email.
- The form collects first and last name, email, mobile, WhatsApp, address, NIC or passport number,
  study status (undergraduate, graduated, not a university student), university and current workplace.
- The registration is on the super admin's waiting list at once, with a needs-action notification. The
  person is also asked to confirm their email (link valid 48 hours). **Changed 26 Dec 2026:** before, people
  who hadn't confirmed were hidden from the super admin. Now they show as "Email not confirmed" and can be
  approved; the set-password link goes to that email, so only its owner can start using the account.
- The super admin approves it as **Coordinator** (one or more chapters), **Advisor** (one or more university clubs), **District Director** (one or
  more districts) or **President** (one chapter), or rejects it with an optional reason (emailed).
- Approval creates the portal account (or adds the role to one made in the meantime) and emails "You have
  been approved" with a set-password link; access starts once the password is set. The Approved list shows
  who hasn't set one yet, with a button to send the link again. No password is stored for a registration that is never approved.
- Code: `registrationService.ts`; portal: Portal users > Waiting for access and Sign-up links tabs,
  `/register`. Test: `registration.db.test.ts`.

## Complaints and suggestions to the Founder (decided 20 Dec 2026)

- A Volunteer can send a complaint or a suggestion (subject, text, up to 5 attachments: images, PDF or
  Word) straight to the founder: `POST /users/me/founder-messages`; their own list: `GET`.
- **Only super admins can read them.** The routes are under `/portal/admin` (super admin only); no
  District Director, Coordinator or chapter route returns them. The new-message alert goes only to super
  admins and names no one and quotes nothing.
- Attachments go to the private `founder-inbox` storage folder: no public URL is ever returned, and the
  founder downloads them through 5-minute signed links.
- The founder marks messages read or closed and keeps a private note; the Volunteer sees the status but
  never the note. Portal: Founder inbox. Code: `founderInboxService.ts`. Test: `founderInbox.db.test.ts`.
- The app screen comes with the mobile app.

## Volunteer app: invites, history and leaderboards (requested 20 Dec 2026; API built, app screens come with the app)

- **Invite a friend.** `GET /users/me/invite` gives the Volunteer's own 8-character code, a ready
  message and a WhatsApp share link (the app opens WhatsApp so they can pick a friend), plus the
  friends who joined. The friend enters the code in their first 14 days (`POST /users/me/invite-code`,
  or `inviteCode` with their details). Changed 20 Dec: see "Gem table, compulsory activities and referrals" below
  (25 gems after the friend's first verified activity). One reward per friend, at most 25 rewarded
  invites a year, no own code. Set `INVITE_LINK_BASE` to add an app download link to the message.
  Code: `inviteService.ts`, `gem_awards` table. Test: `activity.db.test.ts`.
- **Gems history.** `GET /gems` now has `history`: every gem earned (approved claims and invite gems),
  newest first. Gem totals everywhere include invite gems.
- **My projects.** `GET /users/me/projects?when=UPCOMING|PAST|ALL`: each project with the Volunteer's
  RSVP, organising-committee roles, check-in and check-out times, how check-out happened, any leader
  fix, time counted and points (Pending or Added), plus a summary. `GET /users/me/points` and
  `/users/me/positions` keep the points history and Exco/board positions.
- **Leaderboards.** `GET /users/me/leaderboards?year=2027`: chapter top 10 and network top 10 by points
  added in that (Sri Lankan) calendar year, top 10 by total gems (all-time since 29 Dec 2026), and the top 10 gem activities (highest
  gems). Ties share a place; the Volunteer's own rank is included; suspended or blacklisted Volunteers
  are left out.
- **Plastic amounts are never shown to Volunteers** (they only appear in leader reports).

## Discover, skills, RSVP questions and phone numbers (requested 20 Dec 2026)

- **Skills and interests.** Volunteer profiles have `skills` and `interests` (lists). The app offers a
  preset list (`GET /projects/options`: Photography, Videography, Graphic design, Public speaking,
  Research, Social media, Event management, Software development, Environmental education,
  Fundraising, Content writing, Translation, plus First aid and Driving) and Volunteers can type their
  own. They are set at sign-up (`completeDetails`) and edited any time (`PATCH /users/me`); sending the
  list replaces it, so adding and deleting are both one call. Duplicates are removed ignoring case and
  preset spelling wins.
- **Project fields for Discover.** Leaders can add causes (9 presets or their own), skills that would
  help, places for Volunteers (RSVP closes when full), family-friendly, transport provided (with a
  note) and one custom question. All optional, in the project form under "Help Volunteers find this
  project".
- **Discover.** `GET /projects/discover` lists upcoming approved projects the Volunteer can join, with
  filters: near me (`lat`, `lng`, `radiusKm`, default 25 km, sorted by distance), this weekend
  (Saturday to Sunday, Sri Lanka time), district, university/chapter, cause, skill or "match my
  skills", online or in person, duration (up to 3 h, up to 5 h, longer), places left, family-friendly,
  transport and text search. Each result has `distanceKm` and `spotsLeft`.
- **Confirming takes 2 to 4 questions, not one tap.** `GET /projects/:id/me` returns `rsvpQuestions`.
  Saying "going" needs `answers`: how they'll get there (in-person only: own, public, needs a ride),
  family members coming (family-friendly only, 0 to 5), agreeing to the safety guidelines (always), and
  the leader's own question if set. Leaders see the answers on the project's Volunteers tab.
- **Any-country mobile numbers.** Numbers are checked with libphonenumber and stored as +E.164. The
  default country is Sri Lanka (`phoneCountry`, default `LK`), so local numbers like 077 123 4567 work;
  foreign numbers work with their + code or another `phoneCountry`. Sign-in codes go by email, so phone
  numbers are contact details only.

## Volunteer points vs gems, and online projects (Nish, 20 Dec 2026)

- **Volunteer points = volunteer marks = volunteer hours.** One thing, earned only by taking part in an
  approved project held in person (for projects before 25 Dec 2026: 10 points an hour, or the District Director's set number).
- **Online projects (webinars, seminars): people who join get no points.** Only the project's organizing
  committee earns, for the whole project time, when the report is approved. The app shows 0 possible
  points for online attendees. Code: `pointEarners` in `reportService.ts`, `pointsFor` in
  `participationService.ts`. Test: `reports.db.test.ts`.
- **Gems are separate:** self-driven good deeds outside approved projects, built for a gem
  competition. Gems never come from project hours.

## Public projects map (requested 20 Dec 2026)

- **`/explore` on the portal site, no login.** A map (OpenStreetMap tiles via Leaflet) and a list of
  approved projects from the last 7 days and the next 14, including cancelled ones (marked). Click a dot
  or a project for: date and time, place (with a Google Maps link and any extra check-in points), host
  chapter or national districts, description, causes, family-friendly and transport, partners, and the
  organizing committee with each role's contact number (the first role is the project head). Joining and
  earning points needs the app; the page links to the App Store and Google Play (addresses in
  `portal/src/components/app-links.tsx`; `APP_STORE_URL` and `PLAY_STORE_URL` on the API override them
  on `/explore`). Shared Volunteer profiles have the same buttons.
- **API:** `GET /public/projects` (cached 5 minutes). It never returns Volunteer lists, RSVPs, emails,
  user ids, meeting links or plastic amounts. Online projects are listed but not on the map.
  Test: `publicProjects.db.test.ts`.
- **Map tiles need a referrer:** OpenStreetMap blocks sites that hide the `Referer` header
  ([tile policy](https://operations.osmfoundation.org/policies/tiles/)). `staticwebapp.config.json`
  therefore sends `Referrer-Policy: strict-origin` (the site address only, never the page path or a
  link's token). Don't set it back to `no-referrer`: every portal map would show "Access blocked".
- **Privacy note:** committee contact numbers are public on this page, as asked. Leaders can type a
  different contact number for a role (for example a chapter phone) instead of the Volunteer's own.

## Gem table, compulsory activities and referrals (Nish, 20 Dec 2026)

- **The gem table** (`gem_activities`) lists what earns gems and how many. The super admin edits
  values and wording, adds and removes activities, and marks compulsory ones on the portal's
  **Gem table** page (`/portal/admin/gem-activities`). Changes apply to gems given from then on.
  Starting values (Nish's list): complete volunteer profile 10 (automatic), orientation 25, training
  course 30, organise an approved event 100, awareness programme 75, verified pollution report 15,
  recruit a volunteer who completes an event 25 (automatic), monthly challenge 50, mentor a new
  volunteer 50, plus "Other act of kindness" up to 5 (the old 1-to-5 claims). **No gems for project
  hours** (Nish dropped "one verified volunteering hour = 20 gems"): hours give volunteer points only.
- **Claims pick an activity.** `GET /gems/activities` gives the app the list, what the Volunteer has
  done and their award eligibility. A claim sends `activityId` (none = "Other act of kindness"). The
  chapter leader gives the activity's value, or fewer if only part was done (slider up to the value).
  Automatic activities can't be claimed. Removed activities stay in history but can't be claimed;
  built-in ones (profile, referral, other) can't be removed, only changed.
- **Complete volunteer profile** is given once, automatically, when name, birthday, phone, photo and at
  least one skill are filled in (Claude's definition).
- **Compulsory activities gate awards.** A Volunteer is eligible for awards (Volunteer of the month,
  recommendation letters) only after doing every compulsory activity. The app and the Volunteer's
  Gems tab in the portal show what is still missing. The 500-point certificate is NOT gated: it stays
  on volunteer points as decided earlier (Claude's reading).
- **Referrals (replaces "2 gems at sign-up").** Every Volunteer has a code, a link (once
  `INVITE_LINK_BASE` is set) and a QR payload, with WhatsApp and Facebook share links; Instagram uses
  the phone's share sheet. The inviter gets the "Recruit a volunteer" gems (25) when the friend
  finishes their **first verified activity**: project points added after report approval, or a gem
  claim approved. Still one reward per friend and at most 25 rewarded friends a year.
- **Rewards marketplace will spend gems** (Nish): a spendable balance; the all-time gem total for the
  competition and volunteer points are never reduced.

## Welcome bonus (requested 22 Dec 2026)

- **25 gems for joining**, given automatically once a Volunteer has signed up and filled in "Your details".
  Volunteers who joined earlier get it the next time they open the app. One per account: reinstalling
  doesn't give it again. (Deleting the account and signing up again makes a new account, which gets it.)
- It is the built-in **Welcome bonus** row in the gem table, so the super admin can change the number of
  gems for new Volunteers. Setting it to 0 stops the offer.
- **One total everywhere (changed 29 Dec 2026):** the bonus counts in the app's gem total, the public
  profile, the gem leaderboard and the portal's gem pages (gem holders, totals), because joining is the
  first step in changing behaviour. The gem leaderboard shows this all-time total and doesn't restart
  each year; the points leaderboards stay yearly. The bonus is left out only of Volunteer of the month
  and recommendation letters, which are about good deeds.
- **Celebration popup** on Home (`WelcomeBonusPopup.tsx`, app 2.0.1 and later), shown once: the API keeps
  `gem_awards.seenAt` (`GET /gems` -> `welcomeBonus.showPopup`, `POST /gems/welcome/seen`). App 2.0.0 shows
  the gems and an alert in the notification list, without the popup.
- Test: `welcomeBonus.db.test.ts`.

## Event reminders and calendar (requested 20 Dec 2026)

- **A reminder job runs inside the API every 5 minutes** (`reminderService.ts`, started by `server.ts`;
  set `REMINDERS_OFF=1` to stop it). Sent reminders are recorded (`project_reminders`,
  `project_leader_reminders`) so nothing is sent twice, even with more than one API instance.
- **Volunteers who said "going"**: a confirmation right away (once per project), then 3 days, 1 day and
  2 hours before. Only the nearest window is sent, so someone who says "going" the day before gets the
  1-day and 2-hour ones. Cancellations and time/place changes are always-on alerts. After the project,
  everyone who attended and hasn't rated it gets a feedback request (within 2 days of the end).
  Alert key `PROJECT_REMINDER` (Volunteers can turn it off); `PROJECT_CHANGED` and `PROJECT_CANCELLED`
  are always on.
- **Leaders**: the day before (with how many are going) and the report 3 days before it's due and on
  the due date (reports are due 7 days after the end).
- **Changing an approved project** (Claude's choice, the design had no way to do it): before the start,
  a leader can move the date, time, length, place or meeting link ("Change time or place" on the
  project page, `PUT /portal/projects/:id/schedule`). It does not go back for review; the District
  Director is told (`PROJECT_CHANGED`) and can cancel it. Volunteers going are told, time reminders are
  sent again for the new time, and the change is in the project history.
- **Add to calendar.** The app's project page has `calendar.googleUrl` (Google Calendar) and
  `calendar.icsPath` (`GET /projects/:id/calendar.ics`, for Apple Calendar and Outlook, with a 2-hour
  alarm). "My upcoming commitments" is `GET /users/me/projects?when=UPCOMING`.

## Post-event survey (requested 20 Dec 2026)

- After a project, Volunteers who attended answer once: organisation, safety, team leadership and
  overall experience (1 to 5 each), suggestions (free text) and whether they'd volunteer again
  (yes, maybe, no). All scores are required; suggestions are optional. Old one-question ratings stay
  (`rating` is the overall score).
- The report page shows averages per question, "volunteer again" counts and how many answers scored
  2 or less. **A safety score of 2 or less alerts the chapter's leaders and the District Director at
  once** (`SAFETY_CONCERN`, Claude's choice), so problems are seen before the report.

## Recommendation letters (requested 20 Dec 2026)

- **Rules** (super admin, on the Gem table page): every compulsory gem activity done, at least
  `LETTER_MIN_POINTS` volunteer points (default 100 = 10 hours) and `LETTER_MIN_PROJECTS` projects
  attended (default 2). Defaults are Claude's choices. Stored in `app_settings`.
- **Flow:** the Volunteer asks in the app (`POST /users/me/letters`: purpose, who it's addressed to, a
  note), one waiting request at a time. Their chapter's leaders (Coordinator, President) see it on the
  portal **Letters** page with exactly what the letter will say, add a few words if they like, and
  approve or decline with a reason. District Directors and the national team can view; only the
  chapter's own leaders (or the super admin) sign.
- **The letter is written from verified contributions only**: added volunteer points and hours,
  projects attended, organising-committee roles in projects that took place, Exco/board positions and
  approved gems. The facts are frozen at approval, numbered, and signed with the leader's name and
  role. PDF: `GET /users/me/letters/:id/pdf` (app) and `/portal/letters/:id/pdf`.

## Volunteer of the month (requested 20 Dec 2026)

- **One winner per district per month, chosen by that district's District Director** (or the national
  team). "Management approves" was read as the District Director, Claude's choice. Months follow Sri
  Lanka time.
- **Peer nominations:** in the app each Volunteer can nominate one other Volunteer of their own
  chapter per month, with a reason (`PUT /users/me/nomination`); they can change it until the month
  ends.
- **Ranked candidates** (`GET /portal/month/candidates`), score out of 100, each part compared with
  the best in the district that month: participation = added volunteer hours (25), reliability =
  share of "going" in-person projects actually attended (15), leadership = committee roles in
  approved projects plus active Exco/board positions (15), environment = gems earned (15), peers =
  nominations received (20), community service = approved good-deed claims (10). Weights are Claude's
  choice.
- **Only Volunteers who finished every compulsory gem activity can win.** The winner gets an in-app
  notification and shows in the app (`GET /users/me/month-awards`). A choice can be undone.
- In the first 7 days of each month, District Directors who haven't chosen get one reminder.

## Volunteer retention (requested 20 Dec 2026)

- **Portal page "Retention"** (`GET /portal/retention`) for chapter leaders (their chapters), District
  Directors (their district, with a chapter breakdown) and the national team (all districts).
- "Taking part" = checking in at a project. Each Volunteer has one status (Claude's definitions):
  **Active** (took part in the last 30 days), **New** (joined in the last 30 days, not yet taken part),
  **Never took part** (joined over 30 days ago), **Inactive 30+ / 60+ / 90+ days** (last took part
  30-60 / 60-90 / over 90 days ago).
- Flags on top: **Potential leader** = 3+ projects in 90 days, came to at least 80% of the projects
  they said "going" to, and no active Exco/board position yet. **Often drops out** = 3+ no-shows or
  "going" changed to "can't go" in 90 days.
- **Declining chapter** = Volunteers taking part in the last 30 days fell to 75% or less of the 30 days
  before (only when at least 3 took part before).
- Lists show the Volunteer's phone so leaders can call, and link to the Volunteer's profile.

## Rewards marketplace (requested 20 Dec 2026)

- **Rewards are bought with gems** (product owner's choice on 20 Dec 2026). Spending lowers the
  Volunteer's **spendable** gems only; the all-time gem total (competition, leaderboards, Volunteer of
  the month) and volunteer points never change.
- **The super admin manages rewards** on the portal **Rewards** page (Claude's choice): title, what
  the Volunteer gets, how to use it, an approved partner (or Zero Plastic Movement itself), gem cost,
  how many in total (or no limit), how many per Volunteer (default 1) and an end date. Rewards can be
  paused or removed; codes already given out stay valid.
- **In the app** (`GET /rewards`, `POST /rewards/:id/redeem`, `GET /users/me/rewards`): the Volunteer
  gets a short code (e.g. `AB7K-9QXP`) to show the partner. Spending is locked per Volunteer and per
  reward, so double taps can't spend the same gems twice or give out more than the stock.
- **Codes given out:** the super admin can check a code, mark it used (once), or cancel an unused one
  with a reason. Cancelling gives the gems back and notifies the Volunteer. Partners have no portal
  login yet.

## Portal menu (requested 20 Dec 2026)

- The sidebar is grouped into sections: Projects, Volunteers, Recognition, District and Admin
  (Dashboard on top). Sections fold open/closed and the choice is
  remembered in the browser; the section holding the open page always shows.
- The menu lives in `portal/src/lib/nav.ts` (one line per page, with who sees it) and its words in
  `portal/src/lib/i18n/en.ts`, keyed by stable names, so a translation is a copy of that file.

- Changed 26 Dec 2026: District settings, Club settings and the signed-in person (with Sign out) are at the top right,
  so the whole left side is for the menu. On narrow screens the two settings links are inside the person's menu. The
  top bar stays in view while a page scrolls. The menu's scroll bar shows only while the pointer or keyboard is in the
  menu; a fade at the edge shows there is more. Code: `top-bar.tsx`, `settingsFor` in `nav.ts`, `.quiet-scroll`.

## Super admin access takes effect at once (fixed 20 Dec 2026)

- Turning super admin on or off on Portal users now works immediately for that person. Before, the
  check read the person's sign-in token, so a District Director made super admin still saw "Only the
  super admin can do this" until they signed out and in again (and a removed super admin kept access
  until then). The check now reads the account itself on every super admin request.

## Chapter Volunteer of the month (requested 20 Dec 2026)

- **Two levels.** Every chapter gets its own Volunteer of the month **automatically**, and the
  District Director still picks one for the whole district.
- **Chapter winner:** when the month ends (Sri Lanka time), the chapter's top-ranked Volunteer who
  finished every compulsory gem activity wins. Same score as the district list (participation 25,
  reliability 15, leadership 15, environment 15, peer nominations 20, community service 10), but each
  part is compared with the best **in the chapter**. Saved once in `chapter_month_awards`; the winner
  gets an in-app notification and the chapter's leaders get `MONTH_CHAPTER`. Nobody qualified = no
  winner that month. Picked by the early-month job (days 1-7) or as soon as a leader opens that month.
- **Who sees it:** the chapter's Coordinator and President (and District Directors and the national
  team) on the portal page "Volunteer of the month", Chapters tab: the ranking, the winner, and for
  the current month who is leading so far. In the app, `/users/me/month-awards` adds the Volunteer's
  chapter winners and their own chapter awards.
- **District pick:** District Directors see the same page with a District tab (default); chapter
  winners are marked in the district list to help them choose.

## Permanent audit log (requested 20 Dec 2026)

Nish: an audit facility across the whole system, seen from super admin level, recording every
approval and every Volunteer marks change by Presidents, Coordinators and District Directors:
who did what, kept forever.
- **Portal only (founder, 26 Dec 2026).** Volunteers' own activity in the app is not recorded. What anyone
  with portal access does there is: President, co-leader, Coordinator, Advisor, District Director,
  project head, national team, evaluator, super admin. Someone who is also a Volunteer is recorded only for
  what they do in the portal. Leader registrations are not recorded, their approval is. Older entries of
  those kinds stay in the table (it is permanent) but are hidden from the page, filters and CSV.
- Every successful change made with a portal account is recorded by one middleware, so new
  routes under `/portal` are covered without extra code. Portal sign-ins are recorded, failed ones on an
  existing account too, and so are password links asked for and passwords set. Refused requests (403, 400) are not actions and are not recorded. Noise is skipped:
  token refresh, read receipts, file uploads.
- Each entry keeps: when, who (name, email and roles as they were then), what (readable label),
  the record it was about (name as it was then) and its chapter, what changed (field before and
  after), what was sent (passwords, tokens and codes hidden), IP address.
- Forever: `audit_logs` has no foreign keys (entries outlive deleted people and records),
  database triggers refuse UPDATE, DELETE and TRUNCATE, and each row is sealed with a SHA-256
  hash chained to the row before. "Check nothing was changed" re-checks the whole chain.
- The entry is written before the response goes out, so a success the caller sees is always on
  record. If writing fails the action still succeeds and the server log says so.
- Only the super admin sees it (portal Admin > Audit log): search, filter by person, action and
  date, per-record history, CSV download (the download is itself recorded).

## Project suspension by the District Director (approved and built 21 Dec 2026)

- Nish asked (20 Dec 2026) that a District Director can suspend a project, finished or not, that turns
  out to be unethical or fake. Details confirmed 21 Dec 2026; full rule in
  `docs/BACKEND-PLAN-FROM-DESIGN.md` section 8.1.
- Who: the District Director of the project's district (for a national project, of its assigned
  districts), the national team, super admins. Not chapter leaders. A reason (10+ characters) is required.
- Only approved projects (upcoming, live or completed, report approved or not) can be suspended.
  Status becomes `SUSPENDED`; the project is never deleted and shows in red everywhere (portal badge,
  project banner, Volunteer points history, app project card and page).
- Points: the project's points entries become `REVERSED` and its manual points become `REVERSED`
  (`reversedFrom` keeps ADDED or WAITING_APPROVAL). Totals only count ADDED, so each Volunteer loses
  exactly what that project gave. Gems are not touched. Pending points from it are dropped.
- Certificate: withdrawn (no download) while the Volunteer is under 500; back at 500, same number.
- Upcoming: leaves Discover and Upcoming; GOING RSVPs become CANT_GO ("Project suspended").
  Check-in, RSVP, report approval and new manual points for it are refused.
- Counts: suspended projects are not APPROVED, so chapter and district numbers, Volunteer of the
  month and letters leave them out.
- Volunteers who took part and the project's leaders are told, with the reason (Volunteer alert
  `PROJECT_SUSPENDED`, always on). The audit log gets the request plus one entry listing every
  Volunteer's points change.
- Lift (`POST /portal/projects/:id/lift-suspension`, reason required): back to APPROVED, points and
  manual points restored, certificates re-issued at 500, Volunteers told.
- Code: `suspensionService.ts`; test `suspension.db.test.ts`.

## Trail projects: check in at the start, check out at the finish (approved and built 21 Dec 2026)

- Nish asked (20 Dec 2026) for projects like the Zero Plastic Trail, which walk from place A to place B.
  Plan approved as posted on 21 Dec 2026.
- Create step 2 asks "Do Volunteers check out at a different place from where they check in?" (No by
  default, so normal projects are unchanged). Yes: the leader sets a finish point (name, pin, radius
  25-400 m), required before sending for review. In person only.
- Check-in works as before at the start (project location and any extra check-in sites).
- Check-out only inside the finish point's radius; the app sends the location. Checking out at the start
  is refused with a clear message (OUTSIDE_CHECK_OUT_AREA). Reaching the finish before the end time is a
  normal finish, not "left early". Check-out stays open until 2 hours after the end time; time after
  the end doesn't count.
- No automatic check-out on a trail: someone who never checks out at the finish shows "Didn't check out
  at finish" (NO_CHECK_OUT) and earns nothing until a leader marks them finished with Fix attendance
  (reason required, in the audit log). That is also the override for a dead phone or bad GPS.
- Points: for the time from check-in to check-out, with the same rules as every project.
- App: after check-in, a "Head to the finish" bar with the distance and a Maps link; Check out sends the
  location. Code: `participationService.ts` (`trailCheckOut`); test `trail.db.test.ts`.

## Compulsory meeting attendance (approved and built 20 Dec 2026)

- **Saturday Exco meeting**: every chapter's President attends, or a representative in their place;
  Secretary and the rest of the Exco/board are recorded too. Recorded per chapter by its Coordinator
  (a district club's Coordinator covers the district's chapters) or anyone above (District Director,
  national team, super admin). Presidents can view their own chapter's record.
- **Sunday Coordinators meeting**: every Coordinator of the district. Recorded only by a District
  Director (or national team / super admin). A Coordinator sees only their own attendance.
- The chapter's result is worked out: Present (the President came), Represented (someone replaced
  the President; any Volunteer of the chapter can), Absent, or Excused (apologies, note required,
  counts as absent). Who attended is stored against each person and chapter.
- Defaults approved with the screens: meetings are per district; Coordinators can save or correct
  a record for 7 days after the meeting, after that only a District Director or above; no points
  or gems; the chapter's leaders get a "Missed Exco meeting" alert when it is marked Absent;
  portal only (not in the Volunteer app).
- Code: `meetingService.ts`, tables `meetings`, `meeting_records`, `meeting_attendees`; portal
  `/meetings/` (overview), `/meetings/exco/`, `/meetings/coordinators/`, `/meetings/club/`.
  Test: `meetings.db.test.ts`.

## Project Excellence Rating System (21 Dec 2026)

- Requested by the founder as a full specification (sections 1-28). Full guide: `docs/PROJECT-EXCELLENCE.md`.
- Kept separate from the existing short report (DD review -> points), which is unchanged. The
  excellence report is its own record, prefilled from portal data.
- Score: rating/10 x max marks per criterion, averaged across evaluators (or the moderated rating),
  summed, rounded once to 2 decimals. One implementation (`services/excellence/scoring.ts`).
  Reference project = 81.00 Gold.
- Roles: national admin = NATIONAL scope or super admin; evaluators and moderators = new panel table
  managed only by the super admin; District Directors read without restricted data.
- Framework is versioned JSON; every evaluation keeps its version, so history is never recalculated.
- Approved results are immutable in the database (trigger); reopening supersedes, never edits.
- Objectives lock when the DD approves the project; later changes need a reason and approval.
- Restricted evidence goes to the private storage folder and is served by short signed links.
- Serious open compliance concerns withhold publication and award eligibility; never part of the score.
- Award winners are always chosen by people; the system only builds shortlists from published results.
- Sample data is a development-only script that refuses non-local databases.
- 29 Dec 2026: the menu item is only for District Directors, the national team and the super admin. Clubs use the
  project's Report tab and evaluators the alert under the bell; the pages and the API rules are unchanged.

## Clubs shown in the app (22 Dec 2026)

- The founder asked that the app lists only real clubs. University clubs have a "Shown in app" switch
  that only the super admin can change, for one club or many at once; district clubs are always shown.
- Hiding only takes the club out of the app's club list and stops new joins. Volunteers already in it
  keep their club, points and projects, and the portal still lists it. It is not "Deactivate".
- New clubs start shown. Code: `clubs.shownInApp`, `PUT /portal/clubs/shown-in-app`.
  Test: `clubs.db.test.ts`.

## Active and pending clubs (26 Dec 2026)

- The founder asked to keep the performing clubs apart from the rest in the super admin's own portal view.
  The super admin marks a club **active** or **pending**, for one club or many at once. New clubs start pending;
  the first active clubs were set by migration `20261226093000_first_active_clubs`.
- Pending clubs stay open: Volunteers find and join them as before. It is not "Shown in app" (which stops new
  joins) and not "Deactivate". Only the super admin can change the mark.
- **Standard for the whole portal** (founder, 26 Dec 2026): for the super admin, the national team and District
  Directors (their own districts), every page that lists clubs opens on active clubs, and pending clubs are the
  other choice. One switch in the top bar, "Active clubs | Pending clubs", follows the person from page to page
  and is back on active clubs when the portal is opened again. Someone with no active club starts on pending.
- Presidents, Coordinators and Advisors have no switch: they see the clubs assigned to them, as before.
- The switch covers Dashboard, Projects, Reports, Project excellence, Messages, Volunteers, Exco and board,
  Meetings, Retention, Gems, Volunteer of the month and Letters. Chapters has the same choice as two tabs.
- Nothing is lost on the closed side: the switch shows how many projects and reports wait for approval there,
  a link to one club opens it whichever side it is on, and approval pages and alerts cover all clubs.
- National projects count as active. Volunteers with no club are listed with the pending clubs (national team).
  Volunteers also has "Every club, active and pending". Deactivated clubs are on the pending side.
- Meetings opens on all districts in one list for people who look after more than one.
- Only active clubs count in "no leader" alerts.
- A pending club shows "Ready" at 30 Volunteers (`CLUB_READY_AT` in the portal). It is only a hint: the super
  admin decides.
- Code: `clubs.performing`, `PUT /portal/clubs/performing`, `GET /portal/clubs/sides`, `?clubs=active|pending` on
  the list endpoints (left out: every club), portal `lib/club-side.tsx`. Tests: `clubs.db.test.ts`, `meetings.db.test.ts`.

## Volunteers page: all clubs, newest first (22 Dec 2026)

- The founder asked that the Volunteers page opens on Volunteers from all clubs, newest registration
  first, one page at a time. "All clubs" is always limited to the clubs the signed-in person can see.
- National team, super admin and District Directors open on all clubs of the chosen side (see "Active and pending clubs"); club leaders still open on
  their own club, and can pick "All clubs" when they lead more than one.
- Volunteers who finished sign-up but have no club are included for the national team only ("No club yet").
  Blacklisted and deleted accounts are not.
- Code: `GET /portal/volunteers`, `GET /portal/volunteers/summary`. Test: `clubs.db.test.ts`.

## Interest university (24 Dec 2026)

- The founder asked that people who aren't students, such as a lecturer, can follow a university. Volunteers of
  type Professional, Corporate employee or Other join a district club as their one club and may also choose one
  **interest university**, at sign-up or later in Edit profile. It is optional and can be changed or removed.
- It is not a membership: they aren't counted in the university club, get no messages from it and can't be verified
  as a student. Students and anyone in a university club can't choose one, except independent Volunteers,
  and becoming a student in a club removes it.
- They see that club's projects with their own club's on Home and in Projects, get the "New projects" alert for them,
  and can filter by it. It shows on their app profile, public profile and the portal's Volunteer profile.
- Only active university clubs shown in the app are offered. Hiding a club later keeps existing choices.
- Code: `profiles.interestClubId`, `PATCH /users/me`, `GET /projects?where=INTEREST`. Test: `interestUniversity.db.test.ts`.

## Old app history (25 Dec 2026)

- The founder asked that Volunteers keep what they did in the previous app: their join date, their total marks as
  the old profile showed them, and an "Old app history" section with project, date and marks. Leaders see the same
  in the portal, to answer "my marks are missing".
- **Marks.** Checked in and out: the old attendance marks plus any marks added by hand. Checked in, never out: the
  project's assigned marks, or the marks added by hand if those are higher. Added by hand only: those marks. Nobody
  gets less than the old app showed.
- **Hours** are check-in to check-out, else the project's planned length, at most 12 a project.
- **What they count for.** Total, level, certificate and recommendation letters. Not the yearly leaderboards or
  Volunteer of the month, which are about this year's work.
- **Volunteer since** is the earliest of the old registration and the first old project.
- **Whose record it is.** The system links a record only when the verified email is the same and the mobile number or
  a name also agrees. Mobile numbers aren't verified here, so a number alone is only a suggestion. Coordinators,
  Advisors and above link the rest by hand, or answer a request from the app. Leaders see masked contact details; the
  national team sees them in full. Only District Directors and above can unlink; only the national team corrects marks.
- **Finding the rest** (founder, 29 Dec). People who changed their email and number, or signed in with Apple, are
  suggested by the same full name (one letter may differ), the club and district, and the email or number they typed in
  "Find my old app history". None of these ever links by itself. The leader sees the account and the old record next to
  each other and must write how they checked the person; the note stays with the link (`linkNote`).
- **Import.** The super admin picks the old database file on the "Old app records" page. The browser reads it and sends
  only names, contacts, projects and marks (the API refuses any other field), shows totals, and saves after a second
  click. Volunteers see nothing until "Turn on". A newer file can be imported again: links, corrections and deleted
  accounts are kept as they are. Deleting an account also wipes its old record's personal details.
- **Giving a deleted person's record back** (founder, 1 Jan 2027). The marks stay on the wiped record, and the old database
  file itself is never changed. When the owner asks, the super admin opens "Deleted accounts" on the "Old app records" page,
  picks the old file again and restores the record. It is then free and is linked like any other. The audit log keeps the old
  account's number and the reason, not the personal details.
- One old record belongs to one account. One account may have several; a project on two of them counts once.
- **Which old projects count** (founder, 25 Dec): not test projects ("test" as a word in the name). All others count,
  however few people took part. A "4 or more people" rule was live for a few hours and dropped the same day: it left 47
  Volunteers with less than the old app showed. Left-out projects stay visible in the portal as "Not counted";
  the national team can put one back or leave one out, with a reason, and a new import keeps that decision.
- **Old Volunteers aren't accounts** (founder, 25 Dec): they stay old records until the person signs in to this app, so
  they don't change the Volunteer numbers. The Volunteers page has a second view, "Old app, not joined yet", for the
  national team (everyone) and District Directors (their districts, contact details masked).
- Marks of more than 300 added by hand for one project are listed for the national team to check. They count meanwhile.
- App versions before 2.0.2 show the old projects in the normal monthly history.
- **Points given by hand** now need a project name and date (a chapter project, or typed), and leaders see who gave them.
  The date decides the month and the leaderboard year.
- Never commit the old file or real records. Tests use invented people.
- Code: `old_app_*` tables, `oldAppImport.ts`, `oldAppService.ts`, portal `/old-app/`. Tests: `oldApp.db.test.ts`,
  `oldAppImport.test.ts`.

## Joining two accounts of one person (29 Dec 2026)

- The founder asked for it: some people sign in once by email and once with Apple or Google, or change their email, and
  end up with two profiles. "Join two accounts" on a Volunteer's portal page brings them together.
- **Who** (founder): District Directors, when both accounts are in clubs of their districts, and the head office for all.
  Not Coordinators. Only the head office can undo it. A note on how the person was checked is required.
- **What happens.** One profile is kept: its name, photo, email, mobile number and club stay. Everything earned on the
  other moves to it, and all sign-ins of both open it, also a phone that is still signed in to the other one. If the kept
  profile has no club, the other one's club is used.
- **Nothing counts twice.** A project on both accounts counts once, with the side that has more points. The same gem
  activity counts once, and gems for inviting yourself go. The kept account's certificate number stays.
- **No way around a sanction.** A suspended or blacklisted account can't be joined, and being hidden from the Feed carries over.
- **Undo.** The other account isn't deleted: it keeps `mergedIntoId`, and `account_merges.changes` lists every row that
  moved. Undo puts each row back; anything new since the join stays with the kept profile. The latest join is undone first.
- `mark_transactions` never change, so they stay on the account that earned them. Deleting the kept account wipes both.
- A new table with a Volunteer's id must be added to `ROW_TABLES` in `accountMergeService.ts`. Test: `accountMerge.db.test.ts`.

## Marks scheme for projects created from 25 Dec 2026 (approved 25 Dec 2026)

- **Who it covers** (founder): every project created on or after 25 Dec 2026, Sri Lanka time. Earlier projects keep the
  earlier rules for good, also when their report is approved later. `projects.markingPolicy` holds the version (1 or 2);
  a database trigger stops anyone changing it. A project created on 25 Dec whose points were given before the release
  stays on version 1.
- **Participation marks**: 1 verified minute = 1 mark, counted to the minute. No set number of points per project.
- **Contribution marks**: organizing committee only. Project stars (1 to 5) x 50 x the Volunteer's rating (1 to 5) / 5.
  3 stars and 3/5 = 90. A committee Volunteer who wasn't at the project can still get them.
- **Online projects**: people who join get nothing. The committee gets the project's length as participation marks, plus
  contribution marks.
- **Who rates** (founder): the District Director (national team for national projects), together with the report review.
  Stars and everyone's rating are needed, a preview is shown, then the marks are given once. The Project Excellence
  score out of 100 is separate and doesn't change marks.
- **No self-approval**: a reviewer who is on the committee (same email), or who sent the report, can't give its marks.
  The super admin may approve a report they sent, but not rate themselves.
- **Corrections**: stars and ratings can be corrected later with a reason. The difference is added as a new line, the
  Volunteer is told, and a certificate follows the 500 rule. Participation marks don't change.
- **Record**: `mark_transactions` has one row per Volunteer and kind of mark, and one for each correction, suspension and
  lifted suspension. Rows can't be edited. Its sum is the Volunteer's total from these projects.
- **Earlier marks**: never recalculated and never split. The app shows them as "Earlier marks", the old app apart. The
  migration compares every Volunteer's totals before and after itself, and stops if one differs.
- **Unchanged**: levels, the 500 certificate, Kindness Gems, extra points given by hand by Coordinators and above.
- App versions up to 2.0.2 get the project's full marks in `fixedPoints`, so they show the right number.
- Code: `markingPolicy.ts`, `marksService.ts`, portal `/reports/marks/`, app `points.tsx`. Tests: `newMarks.db.test.ts`.

## Verified tick on profile pictures (requested 25 Dec 2026)

- A blue tick on the corner of a Volunteer's picture shows that their profile was really checked. It appears
  wherever the picture does: the app, the public profile and the portal.
- It means a verified Volunteer (next section), or a verified student profile in the Volunteer's current university
  club (university email code, or a leader's check). A confirmed sign-in email alone never gives it.
- `backend/src/utils/verified.ts` is the one place that decides who gets it. Test: `studentVerification.db.test.ts`.

## Verified Volunteers (founder, 26 Dec 2026)

- **New Volunteers are unverified** until they have checked in at 3 different in-person projects. Then it changes by itself
  and the Volunteer gets an alert. All Volunteers, district clubs included (before, only students could be verified).
- **What counts as a check-in**: at the location in the app, or marked as here by a leader during the project (weak GPS).
  Online projects, no-shows, and suspended or cancelled projects don't count; losing one can make a Volunteer unverified again.
- **Past records** (once, 26 Dec 2026): everyone with 100 marks or more, old app marks included, and at least one check-in
  or check-out was verified, with a comment leaders see in the portal. An old app record linked later follows the same rule.
- 508 old records have 100 marks or more but no check-in at all (marks added by hand only). They stay unverified (founder, 27 Dec 2026).
- **Certificate and letters**: a verified Volunteer in a university club no longer needs a verified student profile for them.
  A university email or student ID still verifies a student at once. District clubs never needed either, and still don't.
- **By hand** (founder, 28 Dec 2026): the head office (national team and super admins) can verify one Volunteer after checking them,
  in a club or not, with a required comment: "Verify Volunteer" on their page in the portal. The page keeps the comment, the
  date and who did it; the Volunteer gets an alert without the comment. No recount undoes it; the head office can take it back,
  with a reason. For everyone else the 3 check-ins stay the rule.
- To undo the one-time update: clear the `verified...` columns where `verifiedMethod` is `PAST_MARKS`. Nothing else was changed.
- Code: `volunteerVerificationService.ts`, `utils/verified.ts`, columns on `users`. Test: `verifiedVolunteers.db.test.ts`.

## Sharing a level on social media (founder, 25 Dec 2026)

- A pop-up shows once at first sign-in and once at each new level, with a picture to share: the Volunteer's photo inside
  the "0" of the logo ("Zero frame"), one colour per level. It never comes back for a level already shown, also when marks
  go down and up again (`users.shareLevelSeen`). One popup at a time: welcome bonus, certificate, then this.
- **A photo first** (founder, 27 Dec 2026, app 2.1.2): without a profile photo the pop-up asks for one, showing the picture with an
  empty place, and then turns into the finished picture. "Not now" is remembered on the phone for that level. The share pop-up
  isn't marked as seen, so it comes once there is a photo. The profile shows the same unfinished picture with "Add photo", and
  without a photo there is nothing to share. The API sends the words (`addPhoto`); older apps ignore it and share the initials.
- **Under 18:** the photo step says to ask a parent or guardian, and the pictures show the first name only, without school or club.
- The camera mark on the profile picture adds or changes the photo there and saves it at once.
- Initials are the first and last name everywhere ("Kasun de Silva" is KS).
- Under 500 marks there is no level to share. The picture says "Happy to be a ZeroPlastic Volunteer", with the joining date until
  there are hours to show.
- The same pictures are always in the profile: my level, my hours, when I started.
- We only make the picture. The app opens the phone's share menu, and the Volunteer picks Instagram, Facebook, LinkedIn or
  any other app and writes their own caption there. The app prepares and copies no text.
- Hours are rounded down, so a picture never claims more than was recorded. Suspended Volunteers don't get the pop-up.
- The API draws the pictures, so the design and wording can change without an app release (raise `DESIGN` in
  `shareService.ts`). It opens profile photos only from our own storage.
- Code: `sharePicture.ts`, `shareService.ts`, app `share.tsx`, `ShareLevelPopup.tsx`, `PhotoChoice.tsx`. Test: `share.db.test.ts`.

## Titan and Platinum levels (founder, 25 Dec 2026)

- Two levels above Legendary: **Titan** from 5,000 marks and **Platinum** from 7,000. The earlier levels stay: Rookie 0,
  Certified 500, Hero 1,000, Super Hero 2,000, Legendary 3,000.
- The level is worked out from the total each time, old app marks included. Nobody's marks change, and Volunteers who
  already have the marks get the new level at once, without a "You reached" alert.
- The apps and the portal take the list of levels from the API, so app versions already in the stores show them too.
- Code: `LEVELS` in `pointsService.ts`. Test: `points.db.test.ts`.

## Volunteer Feed (founder, 25 Dec 2026)

- The app's Feed tab, "Your known network", takes the place of the Club tab. The club page opens from the "My club" card
  on Home (same route, `/club`, so links in alerts still work).
- **Who shows:** only people the Volunteer has met. Both checked in to the same in-person project (a leader's attendance
  fix counts, a no-show doesn't), or both served on the same project's committee (from the project's start). The same
  club or university is not enough. Suspended, cancelled and deleted projects don't count.
- They see each other **as soon as both have checked in**. No check-out and no project report is needed (founder,
  25 Dec 2026, replacing the first plan to wait for the report).
- **Online projects never count here**, not even for their committee, and aren't listed on Feed profiles (founder, 25 Dec
  2026). Every project from the old app counts when both records are linked, online ones included.
- A profile lists a project that is still running only to people who are there too, so the Feed never tells others where
  someone is right now.
- Newest project first. Each person shows once, under the latest project the two share.
- **What shows:** photo, name, verified tick, level, marks and projects. Never phone, email or birthday, and no link to the
  public profile page, which shows the email. The API checks on every request that the two have met.
- **Hiding:** the Volunteer's own switch (Profile, Feed settings), and Coordinator and above in the portal with a reason.
  Staff's choice wins. Under 18s, and accounts without a birthday, start hidden until they switch it on themselves.
  Someone who is hidden can look at the Feed but can't send thanks.
- **News** on top, up to 7 days old: thanks received, new levels, and "6 people you know are going to ..." (a count from
  2 people up, never names). Built from the `LEVEL_UP` alerts and RSVPs, so nothing extra is stored.
- **Say thanks / well done:** one tap, no text, so there is nothing to moderate. Once per shared project or level, with a
  phone alert (`FEED_THANKS`) the Volunteer can switch off.
- **Report this profile** goes to the Founder inbox. The Volunteer can also block: the two stop seeing each other, and it
  can be undone in Feed settings. App stores ask for both when people see each other's photos.
- Code: `feedService.ts`, app `(tabs)/feed.tsx`, `person/[id].tsx`, `feed-search.tsx`, `feed-settings.tsx`, portal
  `feed-card.tsx`. Test: `feed.db.test.ts`. The privacy page describes all of this: keep them in step.
- **For the app stores:** Terms of use on the portal (`/terms/`), linked from sign-in, Profile and the first time the Feed
  opens (tap to agree). The clearest offensive words are refused in names and bios (`cleanText.ts`). Feed searches are left
  out of the server log. Demo data puts the store review account in a finished sample project, so reviewers see people.

## Club email addresses with President access (founder, 26 Dec 2026)

- The 17 active university clubs each have their own email address. It is the club's contact email, and a portal account
  with President access to that one club only. The current President uses it; a new President sets a new password.
- Set up once, when the API starts, with an email to set the password. The outcome per club is kept in `app_settings`
  and each club has an audit log entry. A finished club is skipped, so later changes in the portal stay. A failed email
  is tried again at the next start.
- Someone who already has President access to a club keeps it. An existing portal account on the same email isn't changed.
- The account carries the club's name, so letters it signs show the club, not a person. The super admin can change the name
  on Portal users.
- Code: `clubPresidentAccess.ts`. Test: `clubPresidentAccess.db.test.ts`.

## Publishing finished projects (founder, 26 Dec 2026)

- Once a report is approved, the project shows on the portal's **Publish** page. Make.com writes a caption, a blog title
  and a blog post with the movement's own prompts. **Nothing is posted until a person presses Publish.** Monday isn't used.
- Role **Social Media Manager**: sees only the Publish page and its alerts, for all clubs. The super admin can publish too,
  nobody else can. The API refuses everything else for someone who only has this role (`limitSocialMedia`).
- Each project is published for **ZeroPlastic** or **Impact Center**. Each has its own Facebook, LinkedIn, Instagram and
  website. ZeroPlastic is preselected, and the publisher changes it.
- Make itself answers which pages it can post to, so connecting another page there needs no release here. Pages that aren't
  connected can't be ticked.
- Make gets the project's name, organiser, date, place, description, highlights, partners and totals. Never the problems,
  the spending, or a Volunteer's name.
- Posting sends JPEG copies without the place and phone details hidden in photos. LinkedIn gets the first photo only, and
  Instagram photos are cropped to 4:5.
- Each page gets a project once (unique index). A failed post can be tried again. When Make gives no clear answer, the
  portal doesn't guess: the publisher looks at the page and says whether the post is there, so nothing is posted twice.
- "Demo:" projects can't be published. A published post is changed or removed on the network itself.
- `MAKE_WEBHOOK_URL` (Azure app setting, a secret) is the address of the Make scenario. Without it, texts can be typed
  and saved but not posted.
- Projects held before the portal can be added once at API start, finished and ready to publish (`pastProjects.ts`), with no
  alerts and no marks. One without a club is organised by ZeroPlastic National Movement.
- Code: `publishingService.ts`, `config/make.ts`, portal `publish/`. Test: `publishing.db.test.ts`.

## Sign-up details (founder, 27 Dec 2026)

- A mobile number has a country, Sri Lanka by default, and any country can be chosen. For Sri Lanka 717901094, 0717901094,
  94717901094 and +94717901094 are the same number. It is saved as +94717901094. A typed + or 00 code wins over the chosen country.
- **Shared numbers:** an adult's number belongs to one adult account. Under-18s may share a number with a parent and with
  their brothers and sisters, at sign-up and in Edit profile. Someone who turns 18 keeps the number they have.
- Going back during sign-up never signs anyone out. "Your details", the name included, can be corrected until the Volunteer has
  joined a club. After that the server refuses (409).
- Continue on "Your details" comes after the last field, never fixed above the keyboard, so nobody misses a field. If something
  is missing, the app goes to the first field that needs it, puts the cursor there, shows what is wrong and says it to screen readers.
- Code: app `lib/phone.ts`, `PhoneField.tsx`, `DateField.tsx`; API `hasJoinedClub`. Test: `volunteerAuth.db.test.ts`.

## Apple's hidden email (founder, 29 Dec 2026)

- Someone who signs in with Apple's "Hide My Email" (or without any email) is asked for their usual email: once on top of "Your
  details", then on a card there, on Home until closed, and in Edit profile.
- **Always optional.** Apple rejects apps that require an email after Sign in with Apple (guideline 4), so there is always "Not now".
- The email is saved only after its 6-digit code. Then email code and Google open the same account, and the old app's record can link.
- An email that already belongs to another account is refused: sign in with that account, or have the two joined by the club's leaders.
- It is never shown on the public profile of someone who hid it. Code: `addOwnEmail`, `utils/hiddenEmail.ts`, app `add-email.tsx`.

## School clubs, independent Volunteers and changing club (founder, 27 Dec 2026)

- **Kinds of club:** district, university and school. Anyone can pick any of them at sign-up,
  whatever they chose under "I am a" and whatever their email. Joining a student club makes them that kind of student. A
  university club asks for faculty and year.
- **Sign-up shows only what fits** (founder, 27 Dec 2026): the choices under "I am a" open once the birthday is complete, without
  School student from the 19th birthday. School and university students go straight to the list of schools or universities, with a
  link to the other kinds of club and Independent. Everyone else picks the kind of club first. See `firstClubStep` in the app.
- **School clubs are for students up to age 18** (founder, later on 27 Dec 2026, replacing "no age limit"). From the 19th
  birthday the choice isn't shown in the app, and the server refuses joining, suggesting a school and a District Director's move
  into one. Someone who turns 19 in a school club, or while waiting for one, stays until they change club themselves.
- **Minimum age 13**, to match both stores' rating: a younger birthday is refused at sign-up. Existing accounts are kept.
- **School clubs** are created in the portal with the school's name, one per school in a district. When a school isn't listed,
  the student types its name and it waits under Chapters, Suggested schools, for the District Director and the national team:
  create the club, match it to an existing one, or dismiss it. Everyone waiting joins the club and is told.
- **Independent Volunteers** have no club and can join any project. They and students waiting for a school club see every project.
  They can follow a university.
- A suggested school stays in the portal until the team decides, whether its student leaves or not (founder, 27 Dec 2026). It is
  also listed in Chapters under Schools.
- **Every feature is open without a club** (founder, later on 27 Dec 2026, replacing "gem claims and letters need a club"). The
  head office (national team and super admins) checks their gem claims (portal Gems, "Volunteers without a club") and letters
  (portal Recommendation letters), and is told of new ones. `clubId` is null on these. The certificate needs no club. They can be
  on a national project's committee. Only what belongs to a club or a district stays there: Volunteer of the Month, Exco and
  board positions, club messages and the club leaderboard. Messages to Volunteers without a club are described below.
- **Changing club** is in the app (Profile, Change club), at any time, between any clubs, at once and without approval. This
  replaces "club changes are made in the portal" (21 Dec 2026). Marks, gems, history, project roles and RSVPs stay. Both clubs'
  leaders are told. The District Director's own move in the portal is unchanged and still cancels upcoming RSVPs.
- Exco and board positions of this year and later end in the club they leave, since officials must be its Volunteers. The app says
  so before they confirm, and the positions stay as history.
- Student verification belongs to one university club. It comes back when they return to that club. A district or school club never needs it.
- A suspended or blocked Volunteer can't change club. Someone in a club who suggests a school stays there until its club opens.
- Under 18: the public profile leaves out their email, leaderboards leave out their photo, and adults don't get them in the list for
  Volunteer of the Month nominations, because anyone can join a school club. They start hidden in the Feed as before.
- Apps before this version don't list school clubs (`GET /clubs` returns them only for `type=SCHOOL`).
- Code: API `clubService.ts`, `changeClub.ts`, `schoolService.ts`, `noClub.ts`; app `change-club.tsx`, `ClubTypeChoice.tsx`;
  portal `chapters/schools/`. Test: `schoolClubs.db.test.ts`.

## Independent Volunteers in the portal (founder, 28 Dec 2026)

- **A group of their own, not a club.** Everyone without a club is listed under Volunteers, Independent, and the head office
  (national team and super admins) looks after them as a club's leaders do for theirs. There is no club record behind it: a club
  needs a district, and it would change club and district numbers. They are no longer listed with the pending clubs.
- **Each has a full page:** profile, points history, old app history, gems, certificate, give points, Feed, suspend, blacklist
  and "Place in a club" (any open club in any district; points, gems and RSVPs stay).
- **Suspended without a club** is kept on the profile (`noClubSuspendedAt`), because there is no membership to carry it. The app
  shows it like any suspension: no RSVP, gem claims, letters or choosing a club. It goes with them into a club they are placed in.
- **Messages** go to all of them, or to those going to one project, from the head office and without approval. In
  `club_messages` they have no `clubId` and `withoutClub` true; without that mark a message is to every Volunteer.
- **After one day without choosing a club** someone becomes independent by themselves and is told in the app, so nobody is stuck
  before their first project. Not those with an open request, or whom a club removed or rejected: the head office
  decides ("Make independent" or "Place in a club").
- Gems still come only from approved claims, for everyone.
- Code: `independentService.ts`, `noClub.ts`, `messageService.ts`; portal `volunteers/view/independent-profile.tsx`,
  `all-volunteers.tsx`. Test: `independentVolunteers.db.test.ts`.

## External participants (founder, 27 Dec 2026)

- On a project published by a club, everyone from another club (university, district or school) or without a club is an
  **external participant**, both when they say they're coming and when they check in.
- The project's Volunteers tab shows where Volunteers come from (own club, external, and the external ones by club), a filter,
  and an External label by each name. The label is also in the report's attendance table. Portal only.
- Someone's club is the one they were in at check-in, or at the start if they never checked in, read from their membership
  history. Changing club later doesn't change past projects.
- A national project has no publishing club, so nobody is external: the same summary lists every club.
- Code: `participationService.ts` (`clubAt`), portal `where-from.tsx`. Test: `participation.db.test.ts`.

## Volunteer numbers (29 Dec 2026)

- Every Volunteer has a number, by the date they joined the movement, using the old app's records.
  Shown as `ZP1`, `ZP2`: ZP and the number, no space, dash or leading zeros. The earliest has the lowest number.
- **By registration date**: when they registered in the old app, else the sign-up here. An earlier project date
  ("Volunteer since") doesn't change the order. Same moment: the lower old record id goes first.
- **Old Volunteers who haven't joined this app have a number too**, waiting for them. It is theirs once their old record is
  linked. Without that, numbers would have to move every time one of them signs in.
- **A number never moves or goes to someone else.** New Volunteers get the next one when they finish "Your details", so gaps are
  normal and the highest number isn't the number of Volunteers.
- The one change: someone who got a new number, and whose old record is linked later, gets the older number. If the record is
  unlinked, their own number comes back. With several old records or joined accounts, the earliest counts.
- **Linking changes the join date and the number together** (founder, 29 Dec): on the app's Profile, the public profile and the portal
  pages and lists, both when an old record is linked and when two accounts are joined. The number they had here stays unused and
  is never given to anyone else. The Volunteer lists show "Volunteer since", not the date of signing up here or joining the club.
- Office, demo and test logins of the old app, and demo data here, have none.
- Shown on the Volunteer's portal page, in the Volunteer lists (search and export too) and on the public profile. The app's Profile shows it from the version after 2.1.2.
- Code: `volunteerNumberService.ts`, migrations `20261229030000_volunteer_numbers` and
  `20261229120000_volunteer_numbers_by_registration`. Test: `volunteerNumbers.db.test.ts`.

## Names (founder, 29 Dec 2026)

- A Volunteer can change their full name at any time in Edit profile, as often as they like and without approval. The new name shows
  everywhere at once. This replaces the earlier rule that locked the name after sign-up.
- **Name on your certificate** is a second, optional name (`profiles.certificateName`). Empty: the certificate prints the full name. It can
  change after the certificate is issued: the next download has the new name, with the same number and date.
- Leaders see the printed name by the certificate on the Volunteer's page in the portal.
- English, Sinhala and Tamil letters print; other scripts and emoji are refused for the certificate name. A long name prints smaller, never cut.
- Recommendation letters keep the full name. Letters already approved don't change.
- In the app from 2.1.3. Code: `userService.updateProfile`, `pointsService.certificatePdf`, `nameLetters.ts`. Test: `points.db.test.ts`.

## Short notice and editing sent projects (founder, 1 Jan 2027)

- Projects should still be sent at least 7 days before the event, but it is no longer a block. Presidents and
  everyone else who sends projects can pick **any future date**.
- **Less than 7 days: the project loses marks from its rating**, the Project Excellence score out of 100. The form says so
  before sending, and the project page and the result show it. The amount is 5 marks (Claude's choice): `SHORT_NOTICE_MARKS` in
  `shortNotice.ts` and the portal's `short-notice.ts`. Each project keeps the number it was sent with. Volunteers' own marks don't change.
- Days are calendar days in Sri Lanka. Sent again after a rejection, for the same or a later date than one that was in time, costs nothing.
  Moving a project forward to less than 7 days away costs the same marks; moving it to 7 days or more away takes the deduction off.
- **The super admin can pick any date**, also today or one that has passed, and it never costs marks. Only the super admin can
  approve a project whose start has passed. One that already ended goes in without an alert to Volunteers.
- **The super admin can edit a project that was already sent, at any stage** ("Edit project"). Its status stays, the history and audit
  log record it, and its leaders are told. Volunteers going are told when the time or place changes before it ends. The organiser can't be
  changed. Once Volunteers checked in or the report was sent, it can't move to a future date. Marks already given don't change.
- **Partners in the form** (founder, same day): step 3 adds, edits and removes the project's partners, on drafts too. Each change is saved at
  once. What someone who may approve partners adds or edits is approved at once. A President's edit waits for approval again. Partners on a
  draft reach the District Director when the project is sent. Test: `partners.db.test.ts`.
- The super admin can take the deduction off one project there. Approved Excellence results never change.
- Test: `projects.db.test.ts`, `excellence.db.test.ts`.

## Extra marks on national projects (founder, 1 Jan 2027)

- The super admin can add extra marks to a national project, when creating or editing it: 3 hours is 180 marks, plus 70 extra
  is 250. Volunteers see the total in the app and get it when the report is approved.
- **Part of the time, part of the extra** (Claude's choice): the extra marks are shared by time, rounded to whole marks. Half the
  time gives half the extra. The organizing committee gets them like everyone else who was there; contribution marks don't change.
- In-person national projects under the marks rules of 25 Dec 2026 only. At most 1,000 (Claude's choice). Changeable until the
  report is approved, then fixed. Old and new number are kept in the project history.
- They count inside the participation marks (`points_entries`, `mark_transactions`): extra = marks minus minutes.
- App 2.1.3 and earlier work out the total from the length for rules version 2. So the app API sends projects with extra marks as
  version 1 with the total in `fixedPoints`, shown as "Set by the national team". No app release is needed.
- Code: `pointsFor`, `checkExtraMarks`, `toVolunteerDto`. Test: `extraMarks.db.test.ts`.

## How changes are made

- One pull request per feature: schema migration, service, routes, portal screens, database tests and
  an update to this log go together. CI runs type checks, lint and the database test suite before merge.
- Migrations are data-safe and re-runnable where they seed data; they never reference `public.` or
  create extensions (the app runs in schema `app`).
- After merge the API image is deployed by `deploy.yml` with the full commit sha, then
  `health-check.yml` confirms the API is up with migrations applied.

## Email to old Volunteers about the new app (approved to set up 28 Dec 2026)

- One email, once, to each old Volunteer who isn't in the new app. Super admin only: portal > Messages > Old Volunteers.
  It is off until the super admin has sent themselves a test and pressed Start.
- **Separate service**: Azure Communication Services Email on its own subdomain. Sign-in codes stay on Google Workspace.
- **Small daily groups**: 100, 300, 500, then 900 a day, at most 90 an hour, 8 am to 8 pm Sri Lanka time. This stays below
  Azure's starting limit (100 an hour) and below what Google can send in sign-in codes. Gmail addresses first, most recently
  active first; university addresses last.
- **Left out**: broken, misspelt and test addresses (a corrected guess could reach a stranger), people already in the app,
  a second record with the same mailbox, and anyone who unsubscribed.
- **Never twice**: the record is saved before the email goes out. If the service gives no clear answer, that person isn't tried again.
- **Pauses by itself** when more than 2% of the emails since the last start didn't arrive (from 50 on), or the service refuses.
- **Unsubscribe**: opening the link shows a button, because mail scanners open links. Gmail and Apple Mail have their own button.
- The old app kept no birthdays, so the email says the app is for 13 and over and asks under-18s to ask a parent or guardian.
- Code: `oldAppInviteService.ts`, `oldAppInviteText.ts`, `bulkMailer.ts`, portal `messages/old-volunteers.tsx`.
