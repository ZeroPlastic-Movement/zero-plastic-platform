# Project Excellence Rating System (ZPERS)

The Project Excellence Rating System rates every completed project on a scale of 0 to 100. It is built into the existing portal and API. It uses the same login, roles and audit log, and has no separate app.

## 1. What it does

- **Club report.** Clubs fill in a multi-step excellence report with sections A to O. It has drafts, autosave, a completion percentage, conditional questions, repeatable tables, evidence uploads and a declaration. Facts the portal already holds (RSVPs, attendance, Volunteer hours, committee) are filled in for the club.
- **Locked proposal targets.** Proposal objectives and targets lock when the District Director approves the project. After that, any change needs a reason and an approval, and the original values are always kept.
- **National review.** The national team reviews the report. It can request a clarification (which unlocks the report for the club) and then accept the report. Accepting opens an evaluation that uses the framework version in force on that day.
- **Blind evaluators.** Two or more evaluators score each project (two by default). Each declares a conflict of interest first and then rates 15 criteria from 1 to 10 against the rubric. Ratings of 9 to 10 and 1 to 3 need a written justification. "Pending verification" is a separate state and is not a rating. Evaluators cannot see each other's ratings until they submit their own.
- **Moderation.** If two evaluators' ratings for a criterion differ by 3 or more, that criterion goes to moderation. A moderator records the moderated rating with a reason, and the original ratings are kept.
- **Discussion and verification.** The club takes part in a discussion meeting built around the 7 standard questions. Evaluators record whether each claim checks out (impact, attendance, finance, media, social).
- **Approval.** A national admin approves the result with 3 strengths, 3 areas to improve, comments and recommendations. The score then becomes official and the database blocks any change to it. Publishing makes it visible to the club, which can download a PDF.
- **Reopening.** Reopening an evaluation keeps the earlier result, marks it superseded and starts a new round.
- **Compliance concerns.** Compliance flags are kept separate from scores. A serious flag that is still open withholds publication and keeps the project out of awards.
- **Reporting.** The national dashboard has filters, cards, SVG charts and 9 CSV exports. Each club dashboard has a "Project performance" section, and each completed project's Report tab shows an excellence card.
- **Awards.** Award shortlists are built from published results only. Winners are always chosen by a person.
- **Settings.** The framework is versioned in Settings: weights, rubrics, classification bands, deadlines and questions. The evaluation panel is managed there too.
- **Reminders.** Reminders go out for evaluator due dates, follow-ups and clarifications. The existing reminder tick runs them.
- **Audit log.** Every action is written to the permanent audit log.

## 2. Scoring algorithm (backend `src/services/excellence/scoring.ts`, the only implementation)

1. Each criterion has a rating from 1 to 10 (a whole number) and a weight (maximum marks).
2. Weighted score = rating ÷ 10 × maximum marks, kept at full decimal precision.
3. With several evaluators, a criterion's rating is the average of their valid ratings, unless a moderator resolved it. In that case the moderated rating is used.
4. Final score = the sum of the weighted scores, minus 5 marks if the project was sent less than 7 days before the event (never below 0), rounded once to 2 decimals (half up). No rounding happens at any earlier step.
5. Classification bands: Diamond 95 and above, Platinum 90, Gold 80, Silver 70, Bronze 60, Standard 50, Improvement Required 40, Unsatisfactory below 40.
6. Pillar earned marks and pillar percentages are shown alongside.
7. Each evaluation stores the framework version it was scored with, so a later framework change never recalculates past results.

Reference check: ratings C01 10, C02 8, C03 9, C04 6, C05 8, C06 9, C07 8, C08 9, C09 8, C10 7, C11 9, C12 8, C13 9, C14 6, C15 9 give 81.00, which is Gold. The pillars come to 27.5, 21.5, 11.5, 8.5 and 12. This is covered by unit and database tests.

## 3. Roles and permissions (all enforced in the API)

| Role | Who | Can |
|---|---|---|
| Club leaders | Chapter President, Coordinator or project head for the project | Fill in and submit the report, answer clarifications, update follow-ups, see the published result and PDF |
| District Director | DD of the project's district | Read the report, but not restricted files, finance details or team hours. Approve or reject objective changes |
| Evaluator | Portal account on the panel, assigned to the project | Declare a conflict, rate, record verifications and meeting notes for assigned projects only |
| Moderator | Panel moderator (national admins count too) | Resolve flagged criteria they did not rate themselves (the super admin may) |
| National admin | NATIONAL-scope portal users and the super admin | Review, clarify, accept, assign evaluators, schedule meetings, approve, publish, reopen, compliance, awards, dashboard, exports |
| Super admin | | Everything above, plus framework versions and the evaluation panel |

Clubs never see other clubs' confidential data, evaluator notes, other evaluators' identities on their result, investigations, or unpublished scores. Plastic amounts appear only in the portal and are never shown to Volunteers.

## 4. Database

The migration is `backend/prisma/migrations/20261221080000_project_excellence`. Projects get three new columns: `category`, `subcategory` and `reachLevel`. It also adds 22 tables:

- evaluation_frameworks, evaluation_panel_members
- project_proposals, project_objectives, objective_revisions
- excellence_reports, excellence_report_versions, evidence_files, impact_measurements, clarification_requests, follow_up_commitments
- project_evaluations, evaluator_assignments, criterion_ratings, moderation_flags, evaluation_meetings, evidence_verifications, evaluation_results
- compliance_flags, award_configs, award_candidates, evaluation_reminders

Safety rules enforced by the database:

- CHECK constraints hold ratings to 1–10 and scores to 0–100.
- A trigger blocks changes to an approved result's score, classification, results, approver, framework and round. Only the "superseded" fields may change.
- A trigger blocks any change to a report version once it is stored.

Historical projects get no rows and show as "Not evaluated", never as zero. The migration deletes nothing.

## 5. API (all under `/portal/excellence`, portal login required)

- **Catalogue and framework:**
  - `GET catalogue`
  - `GET|POST frameworks`
  - `PATCH|DELETE frameworks/:id`
  - `POST frameworks/:id/activate|retire`
  - `GET panel`
  - `PUT panel/:portalUserId`
- **Lists:**
  - `GET dashboard`
  - `GET projects`
  - `GET export/:kind` (evaluations, universities, criteria, classifications, volunteers, impacts, status, followups, awards)
  - `GET clubs/:clubId/performance`
  - `GET my-assignments`
- **Report:**
  - `GET|PUT projects/:id/report`
  - `PUT projects/:id/proposal`
  - `POST projects/:id/report/submit`
  - `GET projects/:id/report/versions/:v`
  - `PUT projects/:id/impacts`
  - `POST projects/:id/objectives`
  - `PATCH|DELETE objectives/:id`
  - `POST revisions/:id/decide`
  - `POST projects/:id/evidence`
  - `DELETE evidence/:id`
  - `GET evidence/:id/download`
  - `POST projects/:id/follow-ups`
  - `PATCH|DELETE follow-ups/:id`
  - `POST follow-ups/:id/verify`
- **Review:**
  - `POST projects/:id/review/start`
  - `POST projects/:id/clarifications`
  - `POST clarifications/:id/close`
  - `POST projects/:id/review/accept`
- **Evaluation:**
  - `GET projects/:id/case`
  - `GET projects/:id/workspace`
  - `POST projects/:id/assignments`
  - `POST assignments/:id/remove|conflict|submit`
  - `PUT assignments/:id/ratings`
  - `POST moderation/:id/resolve`
  - `POST projects/:id/meetings`
  - `PATCH meetings/:id`
  - `POST projects/:id/verifications|material-change/ack|stage|approve|publish|reopen`
  - `GET projects/:id/result`
  - `GET projects/:id/result/pdf`
- **Compliance and awards:**
  - `GET compliance`
  - `POST projects/:id/compliance`
  - `PATCH compliance/:id`
  - `GET|POST awards`
  - `POST awards/standard`
  - `GET|PATCH awards/:id`
  - `POST awards/:id/shortlist`
  - `POST candidates/:id/decide`

Writes use optimistic locking (`lockVersion`), so a stale save gets a 409 instead of overwriting newer data.

## 6. Portal pages

The menu item "Project excellence" is shown only to District Directors, the national team and the super admin. The pages themselves still follow the roles in section 3.

- `/excellence/`: national dashboard, "My evaluations" for panel members, and the club's project list
- `/excellence/report/?projectId=`: the club's report form (sections A–O)
- `/excellence/review/?projectId=`: the national team's case page, with tabs for timeline, report, evaluators, discussion, verification, moderation, approval, compliance and follow-ups
- `/excellence/evaluate/?projectId=`: the split-screen evaluator workspace with a live preview
- `/excellence/result/?projectId=`: the result page (score ring, radar chart, pillars, criteria, feedback, PDF)
- `/excellence/settings/`, `/excellence/awards/`, `/excellence/investigations/`

## 7. How to use it

**Super admin, one-off setup**

1. On Portal users, create a portal account for each evaluator, or use existing accounts.
2. Under Project excellence → Settings → Evaluation panel, add each account and switch on Evaluator and/or Moderator.
3. Optional: under Awards, choose "Add this year's standard awards".
4. To change weights or rubrics, create a new draft version, edit it, then Activate it with an effective date. Weights must total exactly 100.

**Club (President, Coordinator, project head)**

1. After the project ends, open Projects → the project → the Report tab → Start excellence report.
2. Work through sections A to O. Changes save automatically. "Not applicable" needs a reason.
3. Upload the required evidence. Financial records, IDs and signed sheets are kept private.
4. Tick all six declaration statements and submit. If the national team asks for a clarification, update the report and resubmit it with an explanation.
5. Once the result is published, open it to see the score and download the PDF. Post follow-up updates on the report.

**National team**

1. On Project excellence, check the "Awaiting review" card and open the case.
2. In Overview, start the review. Then either request a clarification or accept the report.
3. In Evaluators, assign at least two panel evaluators. They are notified.
4. Schedule the discussion meeting. After it, mark it completed, with the club's feedback.
5. Moderators resolve any flagged criteria in the Moderation tab.
6. Approve with 3 strengths, 3 improvements, comments and recommendations. Then publish.

**Evaluator**

1. Open the project from the "Project to evaluate" alert under the bell. District Directors and above can also use Project excellence → My evaluations.
2. Declare whether you have a conflict of interest.
3. Rate each criterion against its rubric. Justify ratings of 9–10 and 1–3.
4. Record verifications, then submit.

## 8. Development sample data

`ALLOW_SAMPLE_DATA=yes npm run seed-excellence-samples` adds 7 sample projects at different stages to a **local** database. Add `-- --remove` to delete them. The script refuses to run when NODE_ENV is production or the database host is not local, so sample data cannot reach production.

## 9. Environment and deployment

No new environment variables are needed. Evidence uploads use the existing R2 storage. Restricted files go to the private `excellence-private/` folder and are served through 5-minute signed links.

Deploy the usual way. The API container runs `prisma migrate deploy` before it starts, which applies the migration. `health-check.yml` checks `/portal/excellence/catalogue` and `/portal/excellence/dashboard`.

## 10. Known limitations

- Uploads are limited to 5 MB per file, the existing portal limit, so long videos should be linked rather than uploaded.
- Charts are simple SVG and have no hover drill-down. The table and CSV exports give the detail.
- The evaluator workspace records verifications, but meeting notes are edited on the national team's case page.
- There is no public leaderboard page. Shared award leaderboards are visible to portal users only.
