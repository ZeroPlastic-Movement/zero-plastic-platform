export type PortalRoleScope =
  "NATIONAL" | "DISTRICT" | "CLUB" | "PROJECT" | "SOCIAL_MEDIA";

export interface PortalRole {
  id: string;
  scope: PortalRoleScope;
  scopeId: string | null;
  title: string | null;
  isClubAdmin: boolean;
  isCoordinator: boolean;
  /** University advisor: Coordinator access to this club only. */
  isAdvisor?: boolean;
}

export interface PortalUser {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  status: "ACTIVE" | "DISABLED";
  isSuperAdmin: boolean;
  hasPassword: boolean;
  lastLoginAt: string | null;
  roles: PortalRole[];
  /** Chapters run through the district club this user leads. */
  managedClubIds?: string[];
}

export interface PortalTokens {
  accessToken: string;
  refreshToken: string;
}

export interface District {
  id: string;
  name: string;
}

export type ClubType = "DISTRICT" | "UNIVERSITY" | "SCHOOL";

/** A school students typed at sign-up that has no club yet. */
export interface SchoolSuggestion {
  id: string;
  name: string;
  district: { id: string; name: string };
  createdAt: string;
  studentCount: number;
  /** Names of the first few students waiting. */
  students: string[];
}

export interface ClubSummary {
  id: string;
  name: string;
  type: ClubType;
  status: "ACTIVE" | "DEACTIVATED";
  district: { id: string; name: string };
}

export interface RoleInput {
  scope: PortalRoleScope;
  scopeId?: string | null;
  title?: string | null;
  isClubAdmin?: boolean;
  isCoordinator?: boolean;
  isAdvisor?: boolean;
}

export interface DistrictDetails extends District {
  about: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  _count?: { clubs: number };
}

export interface ClubListItem extends ClubSummary {
  university: string | null;
  volunteerCount: number;
  leaderCount: number;
  needsLeader: boolean;
  /** University and school clubs can be hidden from the app by the super admin. */
  shownInApp: boolean;
  /** District Directors and above: true = active club, false = pending (open to join, not performing yet). */
  performing?: boolean;
}

export interface ClubDetails {
  id: string;
  name: string;
  type: ClubType;
  university: string | null;
  status: "ACTIVE" | "DEACTIVATED";
  about: string | null;
  coverUrl: string | null;
  logoUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  shownInApp: boolean;
  /** District Directors and above: active (true) or pending (false). */
  performing?: boolean;
  /** University chapters: email domains that verify a student by email code. */
  emailDomains?: string[];
  district: { id: string; name: string };
  stats: { volunteers: number; projects: number };
  leaders: Array<{
    name: string;
    title: string | null;
    email: string;
    phone: string | null;
  }>;
}

export type VolunteerStatus =
  "PENDING" | "ACTIVE" | "SUSPENDED" | "REJECTED" | "REMOVED" | "LEFT";

export type StudentVerifyStatus =
  "NOT_VERIFIED" | "WAITING" | "VERIFIED" | "REJECTED";

export type VolunteerType =
  "SCHOOL_STUDENT" | "UNIVERSITY_STUDENT" | "PROFESSIONAL" | "CORPORATE" | "OTHER";

/** Verified Volunteer or not, the comment, and how many check-ins they have. */
export interface Verification {
  verified: boolean;
  method: "PAST_MARKS" | "CHECK_INS" | "BY_HAND" | "STUDENT" | null;
  verifiedAt: string | null;
  note: string | null;
  /** Who verified them by hand. */
  verifiedBy: string | null;
  checkIns: number;
  checkInsNeeded: number;
}

export interface ClubVolunteer {
  volunteerType?: VolunteerType | null;
  companyName?: string | null;
  membershipId: string;
  userId: string;
  status: VolunteerStatus;
  name: string | null;
  photoUrl: string | null;
  /** Verified tick on the picture. */
  verified?: boolean;
  /** Order of joining the movement, e.g. ZP24. */
  volunteerNumber?: string | null;
  email: string | null;
  phone: string | null;
  /** From the old app when that is earlier. */
  volunteerSince?: string;
  joinedAt: string | null;
  requestedAt: string;
  decidedAt: string | null;
  faculty: string | null;
  studyYear: number | null;
  universityEmail: string | null;
  /** Verified student profile (university chapters). */
  verifyStatus?: StudentVerifyStatus;
  verifyMethod?: "UNIVERSITY_EMAIL" | "STUDENT_ID" | null;
  studentId?: string | null;
  verifyAskedAt?: string | null;
  verifiedAt?: string | null;
  verifyReason?: string | null;
  previousClubId: string | null;
  previousClubName: string | null;
  reason: string | null;
  /** Only on list rows: added points and level name. */
  points?: number;
  level?: string;
  pointsToNextLevel?: number | null;
}

export interface ClubVolunteerPage {
  items: ClubVolunteer[];
  total: number;
  page: number;
  pageSize: number;
  approvalsWaiting: number;
  /** University chapters: student IDs sent by Volunteers, waiting to be checked. */
  studentIdsWaiting?: number;
  closeToNextLevel: number;
}

/** A row of the list across clubs. */
export interface VolunteerWithClub {
  /** Why there is no club: independent, or a student whose school has no club yet. */
  noClub?: "INDEPENDENT" | "SCHOOL_REQUESTED" | null;
  /** Suspended by the head office while without a club. */
  noClubSuspended?: boolean;
  /** A club removed or rejected them, and the head office hasn't decided yet. */
  turnedDown?: boolean;
  schoolName?: string | null;
  userId: string;
  name: string | null;
  photoUrl: string | null;
  /** Verified tick on the picture. */
  verified?: boolean;
  /** Order of joining the movement, e.g. ZP24. */
  volunteerNumber?: string | null;
  email: string | null;
  phone: string | null;
  volunteerSince?: string;
  registeredAt: string;
  /** Null (with status and club) when the Volunteer hasn't picked a club. */
  membershipId: string | null;
  status: VolunteerStatus | null;
  club: { id: string; name: string } | null;
  points: number;
  level: string;
}

export interface AllVolunteersPage {
  items: VolunteerWithClub[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AllVolunteersSummary {
  total: number;
  active: number;
  verified?: number;
  /** Null for anyone outside the national team. */
  noClub: number | null;
  closeToNextLevel: number;
}

export interface FeedStatus {
  shows: boolean;
  hiddenByStaff: {
    at: string;
    by: string | null;
    reason: string | null;
  } | null;
  /** The Volunteer's own switch in the app; null when they never touched it. */
  ownChoice: boolean | null;
  /** Under 18, or no birthday given: hidden until they switch it on. */
  startsHidden: boolean;
}

export interface ClubVolunteerDetails extends ClubVolunteer {
  verification?: Verification;
  /** A university club that a Volunteer who isn't a student follows. */
  interestUniversity?: string | null;
  positions: {
    current: VolunteerPosition[];
    history: VolunteerPosition[];
    projects: VolunteerProjectRole[];
  };
  canAwardPoints: boolean;
  /** Whether they show in the app's Feed. Coordinators and above can hide them. */
  feed: FeedStatus;
  blacklisted: boolean;
  blacklistReason: string | null;
  canBlacklist: boolean;
  club: {
    id: string;
    name: string;
    type: ClubType;
    districtId: string;
    status: "ACTIVE" | "DEACTIVATED";
  };
}

/** A Volunteer without a club, looked after by the head office. */
export interface IndependentVolunteer {
  userId: string;
  noClub: "INDEPENDENT" | "SCHOOL_REQUESTED" | null;
  /** Null: doesn't take part yet, because they are still choosing or a club turned them down. */
  status: "ACTIVE" | "SUSPENDED" | null;
  suspendedAt: string | null;
  reason: string | null;
  schoolName: string | null;
  registeredAt: string;
  lastClub: {
    name: string;
    status: "LEFT" | "REMOVED" | "REJECTED";
    reason: string | null;
    endedAt: string | null;
  } | null;
  joinRequestWaiting: boolean;
  name: string | null;
  photoUrl: string | null;
  verified: boolean;
  email: string | null;
  phone: string | null;
  volunteerType: VolunteerType | null;
  companyName: string | null;
  interestUniversity: string | null;
  verification: Verification;
  positions: ClubVolunteerDetails["positions"];
  feed: FeedStatus;
  blacklisted: boolean;
  blacklistReason: string | null;
}

/** Numbers above the Independent list. */
export interface IndependentSummary {
  total: number;
  waitingForSchool: number;
  suspended: number;
  gemClaims: number;
}

export type ProjectStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "LIVE"
  | "COMPLETED"
  | "REJECTED"
  | "WITHDRAWN"
  | "CANCELLED"
  | "SUSPENDED";

export type ProjectFormat = "IN_PERSON" | "ONLINE";
export type ProjectRejectReason =
  "BRAND_NOT_ALLOWED" | "MISSING_DETAILS" | "DATE_OR_LOCATION" | "OTHER";
export type ProjectCancelReason =
  "WEATHER" | "LOCATION_NOT_AVAILABLE" | "NOT_ENOUGH_VOLUNTEERS" | "OTHER";

export interface ProjectReview {
  id: string;
  reviewerId: string;
  approved: boolean;
  reason: ProjectRejectReason | null;
  note: string | null;
  createdAt: string;
}

export interface ProjectEvent {
  type: string;
  actorId: string | null;
  data: { reason?: string; note?: string } | null;
  createdAt: string;
}

export interface PortalProject {
  id: string;
  status: ProjectStatus;
  /** Null for a national project (no chapter). */
  club: { id: string; name: string; type: ClubType } | null;
  district: { id: string; name: string } | null;
  isNational?: boolean;
  /** National project: districts whose Directors help on the ground (can be empty). */
  districts?: Array<{ id: string; name: string }>;
  /** Volunteers going (list only). */
  rsvpCount?: number;
  /** Report status of a completed project (list only). */
  reportStatus?: ReportListStatus | null;
  title: string | null;
  coverUrl: string | null;
  description: string | null;
  format: ProjectFormat | null;
  sdgGoals: number[];
  startAt: string | null;
  endAt: string | null;
  durationMinutes: number | null;
  locationName: string | null;
  latitude: number | null;
  longitude: number | null;
  checkInRadiusM: number | null;
  meetingUrl: string | null;
  expectedParticipants: number | null;
  /** Discover details shown in the app. */
  causes?: string[];
  skillsNeeded?: string[];
  maxVolunteers?: number | null;
  familyFriendly?: boolean;
  transportProvided?: boolean;
  transportNote?: string | null;
  rsvpQuestion?: string | null;
  lastSavedStep: number;
  rsvpClosed: boolean;
  submittedAt: string | null;
  /** Marks off its Project Excellence score: sent less than 7 days before the event. */
  shortNoticeMarks?: number;
  /** The date it was last sent for in time; the same or a later date costs nothing. */
  inTimeStartAt?: string | null;
  approvedAt: string | null;
  cancelledAt: string | null;
  cancelReason: ProjectCancelReason | null;
  cancelNote: string | null;
  /** Trail projects: Volunteers check out at the finish point. */
  separateCheckOut?: boolean;
  checkOutPoint?: {
    name: string | null;
    latitude: number | null;
    longitude: number | null;
    radiusM: number | null;
  } | null;
  /** Suspended by the District Director (fake or unethical); shown in red. */
  suspendedAt?: string | null;
  suspendReason?: string | null;
  partners: ProjectPartnerLink[];
  documents: Array<{ fileName: string; url: string }>;
  /** Extra check-in points; the project's own location is the main one. */
  sites?: CheckInSite[];
  /** Points each Volunteer gets: suggested by the creator, set by the District Director. Null = 10 an hour. */
  suggestedPoints?: number | null;
  fixedPoints?: number | null;
  /** Marks rules the project was created with. 2 = 1 mark a minute plus committee ratings (from 25 Dec 2026). */
  markingPolicy?: number;
  /** National projects: marks on top of 1 a minute, for the full duration. */
  extraMarks?: number;
  latestReview: ProjectReview | null;
  datePassed: boolean;
  daysToEvent: number | null;
  resubmitted: boolean;
  history?: ProjectEvent[];
  /** Organizing committee (detail only). */
  committee?: CommitteeRole[];
}

export interface ProjectPage {
  items: PortalProject[];
  total: number;
  page: number;
  pageSize: number;
  waitingForReview: number;
}

export type AttendanceStatus =
  | "CANT_GO"
  | "GOING"
  | "CHECKED_IN"
  | "CHECKED_OUT"
  | "ATTENDED"
  | "LEFT_EARLY"
  | "NO_SHOW"
  | "NO_CHECK_OUT";

export interface ProjectAttendance {
  checkedInAt: string;
  checkedOutAt: string | null;
  checkOutType: "NORMAL" | "EARLY" | "AUTO" | null;
  markedByLeader: boolean;
  distanceM: number | null;
  checkInLat?: number | null;
  checkInLng?: number | null;
  minutes: number;
  possiblePoints: number;
}

export interface ProjectVolunteerRow {
  userId: string;
  membershipId: string | null;
  /** Their club on the day of the project. Null: no club. */
  club?: { id: string; name: string } | null;
  /** From another club than the one that published the project, or from none. */
  external?: boolean;
  name: string;
  email: string | null;
  phone: string | null;
  imageUrl: string | null;
  /** Verified tick on the picture. */
  verified?: boolean;
  rsvp: "GOING" | "CANT_GO";
  cantGoReason: string | null;
  answers?: {
    transport?: "OWN" | "PUBLIC" | "NEED_RIDE";
    guests?: number;
    custom?: string;
  } | null;
  rsvpAt: string;
  status: AttendanceStatus | null;
  attendance: ProjectAttendance | null;
  minutes: number;
  possiblePoints: number;
  fix: {
    status: "ATTENDED" | "LEFT_EARLY" | "NO_SHOW";
    minutes: number;
    reason: string;
    fixedAt: string;
  } | null;
}

export interface ProjectVolunteers {
  projectStatus: ProjectStatus;
  format: ProjectFormat | null;
  canMarkHere: boolean;
  zones?: Array<{
    name: string;
    latitude: number;
    longitude: number;
    radiusM: number;
  }>;
  counts: {
    going: number;
    cantGo: number;
    checkedIn: number;
    checkedOut: number;
    earlyCheckOuts: number;
    attended: number;
    leftEarly: number;
    noShow: number;
    volunteerHours: number;
    turnoutPercent: number;
  };
  volunteers: ProjectVolunteerRow[];
}

export type ReportListStatus =
  "DUE" | "OVERDUE" | "WAITING_FOR_REVIEW" | "NEEDS_CHANGES" | "APPROVED";

export type ReportSection =
  | "ATTENDANCE"
  | "WASTE"
  | "SPENDING"
  | "AWARENESS"
  | "LINKS"
  | "PHOTOS"
  | "SUMMARY"
  | "FEEDBACK";

export interface SpendingRow {
  party: string;
  amount: number;
  gave: string | null;
}

export interface ReportLinks {
  social: string[];
  blog: string[];
  press: string[];
}

export interface ProjectReport {
  status: "DRAFT" | "WAITING_FOR_REVIEW" | "NEEDS_CHANGES" | "APPROVED";
  plasticKg: number | null;
  bags: number | null;
  wasteSentTo: string | null;
  spending: SpendingRow[];
  spendingTotal: number;
  budgetFileUrl: string | null;
  budgetFileName: string | null;
  peopleReached: number | null;
  links: ReportLinks;
  photoUrls: string[];
  highlights: string | null;
  problems: string | null;
  round: number;
  submittedAt: string | null;
  sendBackNote: string | null;
  approvedAt: string | null;
  updatedAt: string;
}

export interface ReportComment {
  id: string;
  section: ReportSection;
  body: string;
  round: number;
  createdAt: string;
}

export interface ReportFeedback {
  id: string;
  rating: number;
  organisation?: number | null;
  safety?: number | null;
  leadership?: number | null;
  volunteerAgain?: "YES" | "MAYBE" | "NO" | null;
  comment: string | null;
  highlighted: boolean;
  name: string;
  createdAt: string;
}

export interface ReportMarks {
  marksPerStar: number;
  maxStars: number;
  /** Included in the participation marks (national projects). */
  extraMarks?: number;
  stars: number | null;
  confirmedAt: string | null;
  canRate: boolean;
  canCorrect: boolean;
  /** Why this reviewer can't give the marks. */
  blocked: string | null;
  participation: {
    volunteers: number;
    minutes: number;
    marks: number;
    userIds: string[];
  };
  committee: {
    userId: string;
    name: string;
    imageUrl: string | null;
    verified?: boolean;
    title: string;
    participation: number;
    rating: number | null;
    contribution: number;
  }[];
  history: MarksEvent[];
}

export interface MarksEvent {
  type: string;
  at: string;
  by: string | null;
  data: {
    volunteers?: number;
    points?: number;
    stars?: number;
    participation?: number;
    contribution?: number;
    reason?: string;
    starsFrom?: number;
    starsTo?: number;
    changes?: {
      userId: string;
      name: string;
      from: number;
      to: number;
      ratingFrom: number;
      ratingTo: number;
    }[];
  } | null;
}

export interface ReportPage {
  project: {
    id: string;
    title: string | null;
    startAt: string | null;
    endAt: string | null;
    durationMinutes: number | null;
    locationName: string | null;
    format: ProjectFormat | null;
    isNational?: boolean;
    club: { id: string; name: string } | null;
    district: { id: string; name: string } | null;
    partners: string[];
  };
  status: ReportListStatus;
  dueAt: string | null;
  overdue: boolean;
  canEdit: boolean;
  canReview: boolean;
  canFixAttendance: boolean;
  resubmitted: boolean;
  report: ProjectReport | null;
  comments: ReportComment[];
  earlierComments: ReportComment[];
  attendance: {
    counts: ProjectVolunteers["counts"];
    /** Attended time counts in steps of this many minutes. */
    stepMinutes?: number;
    volunteers: ProjectVolunteerRow[];
  };
  /** Stars, ratings and marks. Null for projects under the earlier rules. */
  marks?: ReportMarks | null;
  feedback: {
    count: number;
    average: number | null;
    averages?: {
      overall: number | null;
      organisation: number | null;
      safety: number | null;
      leadership: number | null;
    };
    volunteerAgain?: { yes: number; maybe: number; no: number };
    concerns?: number;
    items: ReportFeedback[];
  };
}

export interface ReportListItem {
  projectId: string;
  title: string | null;
  startAt: string | null;
  coverUrl: string | null;
  /** Null for a national project. */
  club: { id: string; name: string } | null;
  status: ReportListStatus;
  hasDraft: boolean;
  dueAt: string | null;
  submittedAt: string | null;
  plasticKg: number | null;
}

export interface ReportListPage {
  items: ReportListItem[];
  total: number;
  page: number;
  pageSize: number;
  metrics: {
    total: number;
    waitingForReview: number;
    overdue: number;
    approved: number;
    plasticKg: number;
  };
  waiting: ReportListItem[];
}

// ---------- Points and levels ----------

export interface PointsLevel {
  key: "ROOKIE" | "CERTIFIED" | "HERO" | "SUPER_HERO" | "LEGENDARY";
  name: string;
  min: number;
}

export interface PointsHistoryItem {
  /** Project id, or the manual award's id. */
  id: string;
  kind: "PROJECT" | "BONUS";
  projectId: string | null;
  /** Manual points: why they were given. */
  reason: string | null;
  title: string | null;
  date: string | null;
  clubName: string;
  minutes: number;
  points: number;
  /** SUSPENDED: the project was suspended and these points were taken back (red, not counted). */
  status: "PENDING" | "ADDED" | "SUSPENDED";
  addedAt: string | null;
  suspendReason?: string | null;
  /** Newer marks rules: the two parts of `points`. Null when no split was recorded. */
  participation?: number | null;
  contribution?: number | null;
  committee?: { title: string; rating: number } | null;
  /** Manual points: who gave them. */
  addedBy?: string | null;
}

export interface PointsOverview {
  points: number;
  pendingPoints: number;
  /** Points taken back because a project was suspended. */
  suspendedPoints?: number;
  hours: number;
  projects: number;
  level: PointsLevel;
  nextLevel: (PointsLevel & { pointsToGo: number }) | null;
  progressPercent: number;
  levels: (PointsLevel & { reached: boolean })[];
  certificate: {
    points: number;
    /** The name printed on it: the Volunteer can choose another one than their profile name. */
    name?: string | null;
    unlocked: boolean;
    number: string | null;
    issuedAt: string | null;
    /** Withdrawn while points taken back keep the Volunteer under 500; back at 500. */
    withdrawn?: boolean;
  };
  /** Where the total comes from. */
  breakdown?: {
    participation: number;
    contribution: number;
    extra: number;
    earlierThisApp: number;
    oldApp: number;
  };
  history: { month: string; points: number; items: PointsHistoryItem[] }[];
  /** First record in the old app when there is one, else the sign-up here. */
  volunteerSince?: string;
  /** Order of joining the movement, e.g. ZP24. */
  volunteerNumber?: string | null;
  /** Marks from the old app, already counted in the totals above. */
  oldApp?: { linked: boolean; points: number; projects: number };
}

// ---------- Old app history ----------

export interface OldAppRecord {
  id: number;
  name: string;
  email: string | null;
  mobile: string | null;
  organisation: string | null;
  district: string | null;
  since: string | null;
  /** Order of joining the movement, e.g. ZP24. */
  volunteerNumber?: string | null;
  linked: boolean;
  points: number;
  projects: number;
}

export interface OldAppCandidate extends OldAppRecord {
  why: {
    email: boolean;
    similarEmail: boolean;
    mobile: boolean;
    name: boolean;
    automatic: boolean;
    /** Missing until the API is as new as the portal. */
    fullName?: boolean;
    givenEmail?: boolean;
    givenMobile?: boolean;
    sameClub?: boolean;
    sameDistrict?: boolean;
  };
}

export interface OldAppEntry {
  id: string;
  project: string | null;
  date: string | null;
  place: string | null;
  assignedMarks: number;
  checkedIn: boolean;
  checkedOut: boolean;
  minutes: number;
  attendedMarks: number;
  handMarks: number;
  note: string | null;
  /** Marks by the rules; `points` is what counts (the same unless corrected). */
  marks: number;
  points: number;
  needsCheck: boolean;
  duplicate: boolean;
  /** Why its project doesn't count. Null: it counts. */
  notCounted: "TEST" | "DECIDED" | null;
  corrected: { at: string; reason: string | null } | null;
}

export interface OldAppRecordDetails extends OldAppRecord {
  linkedAt: string | null;
  linkMethod: "AUTO" | "MANUAL" | null;
  linkedBy: string | null;
  /** How the leader checked that it is the same person. */
  linkNote?: string | null;
  oldAppTotal: number;
  entries: OldAppEntry[];
}

export interface OldAppRequest {
  id: string;
  email: string | null;
  mobile: string | null;
  note: string | null;
  createdAt: string;
}

/** The "Old app history" tab on a Volunteer's profile. */
export interface VolunteerOldApp {
  /** Their account in this app, to compare with an old record. */
  account?: {
    name: string | null;
    photoUrl: string | null;
    email: string | null;
    phone: string | null;
    club: string | null;
    district: string | null;
    joinedAt: string;
    points: number;
    projects: { id: string; title: string | null; date: string | null }[];
  };
  canLink: boolean;
  canUnlink: boolean;
  canCorrect: boolean;
  request: OldAppRequest | null;
  records: OldAppRecordDetails[];
  candidates: OldAppCandidate[];
}

// ---------- Joining two accounts of one person ----------

export interface AccountAlike {
  phone: boolean;
  birthday: boolean;
  fullName: boolean;
}

interface AccountRow {
  userId: string;
  name: string | null;
  photoUrl: string | null;
  email: string | null;
  phone: string | null;
  club: string | null;
  district: string | null;
  joinedAt: string;
}

export interface JoinableAccount extends AccountRow {
  why: AccountAlike;
}

export interface VolunteerAccounts {
  canJoin: boolean;
  canUndo: boolean;
  joined: {
    id: string;
    name: string | null;
    email: string | null;
    note: string;
    joinedAt: string;
    joinedBy: string | null;
  }[];
  items: JoinableAccount[];
}

export interface AccountDetails extends AccountRow {
  birthday: string | null;
  signIns: ("EMAIL" | "GOOGLE" | "APPLE")[];
  detailsDone: boolean;
  volunteerSince: string;
  points: number;
  hours: number;
  projects: number;
  gems: number;
  certificate: string | null;
  oldRecords: number;
  recentProjects: { id: string; title: string | null; date: string | null }[];
}

export interface AccountsComparison {
  accounts: [AccountDetails, AccountDetails];
  alike: AccountAlike;
  pointsAfter: number;
  shared: { id: string; title: string | null; points: number }[];
  /** Why they can't be joined now. */
  stop: string | null;
}

export interface OldAppSummary {
  volunteers: number;
  projects: number;
  entries: number;
  withHistory: number;
  oldAppMarks: number;
  marks: number;
  noCheckOut: { entries: number; volunteers: number; marksAdded: number };
  notCounted?: { projects: number; volunteers: number; marks: number };
  levels: {
    certified: number;
    hero: number;
    superHero: number;
    legendary: number;
    /** Missing on imports checked before these levels existed. */
    titan?: number;
    platinum?: number;
  };
  needsCheck: number;
  invalidMobiles: number;
}

export interface OldAppProjectRow {
  id: number;
  name: string | null;
  date: string | null;
  people: number;
  bothPeople: number;
  marks: number;
  counted: boolean;
  leftOut: "TEST" | null;
  decided: { at: string; reason: string | null } | null;
}

export interface OldAppOverview {
  live: boolean;
  volunteers: number;
  linked: number;
  lastImport: { at: string; summary: OldAppSummary } | null;
  check: (OldAppEntry & { volunteer: { id: number; name: string } })[];
}

/** What is left of an old record after its owner deleted their account. */
export interface OldAppDeleted {
  id: number;
  deletedAt: string;
  organisation: string | null;
  district: string | null;
  since: string | null;
  points: number;
  projects: number;
}

export interface OldAppMatch {
  userId: string;
  name: string | null;
  photoUrl: string | null;
  /** Verified tick on the picture. */
  verified?: boolean;
  /** Order of joining the movement, e.g. ZP24. */
  volunteerNumber?: string | null;
  email: string | null;
  phone: string | null;
  club: string | null;
  request: OldAppRequest | null;
  candidates: OldAppCandidate[];
}

export interface OldAppMatches {
  accounts: number;
  automatic: number;
  total: number;
  items: OldAppMatch[];
}

// ---------- Gems (Kindness Quest) ----------

export type GemClaimStatus = "WAITING" | "APPROVED" | "REJECTED";
export type GemRejectReason =
  "PHOTOS_DONT_SHOW_ACT" | "ALREADY_CLAIMED" | "NOT_KINDNESS" | "OTHER";
export type GemActivity = "COLLECTING" | "QUIET" | "STOPPED" | "NONE";

export interface GemClaim {
  id: string;
  /** Null: from a Volunteer without a club, reviewed by the head office. */
  clubId: string | null;
  activity?: { id: string; name: string; maxGems: number } | null;
  maxGems?: number;
  title: string;
  description: string;
  happenedOn: string;
  locationName: string | null;
  latitude: number | null;
  longitude: number | null;
  photoUrls: string[];
  status: GemClaimStatus;
  gems: number | null;
  rejectReason: GemRejectReason | null;
  rejectReasonLabel: string | null;
  rejectNote: string | null;
  canResubmit: boolean;
  resubmittedFromId: string | null;
  resubmittedAsId: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface GemClaimDetails extends GemClaim {
  volunteer: {
    userId: string;
    membershipId: string | null;
    membershipStatus: string | null;
    name: string;
    email: string | null;
    phone: string | null;
    photoUrl: string | null;
    /** Verified tick on the picture. */
    verified?: boolean;
    totalGems: number;
  };
  reviewedBy: string | null;
  edits: {
    oldGems: number;
    newGems: number;
    reason: string;
    by: string | null;
    at: string;
  }[];
  earlier: {
    id: string;
    rejectReasonLabel: string | null;
    rejectNote: string | null;
    reviewedAt: string | null;
  } | null;
  canReview: boolean;
  canEditGems: boolean;
  canUndo: boolean;
  nextWaitingId: string | null;
}

export interface GemHolder {
  userId: string;
  /** Null for Volunteers without a club. */
  membershipId: string | null;
  status: VolunteerStatus | null;
  name: string;
  photoUrl: string | null;
  /** Verified tick on the picture. */
  verified?: boolean;
  gems: number;
  claimsApproved: number;
  lastClaimAt: string | null;
  activity: GemActivity;
}

export interface ClubGemsPage {
  /** Null on the head office's page for Volunteers without a club. */
  club: { id: string; name: string; districtId: string } | null;
  canReview: boolean;
  metrics: {
    totalGems: number;
    gemHolders: number;
    claimsApproved: number;
    claimsWaiting: number;
  };
  activity: Record<GemActivity, number>;
  waiting: {
    id: string;
    title: string;
    happenedOn: string;
    createdAt: string;
    photoCount: number;
    resubmitted: boolean;
    volunteer: { name: string; photoUrl: string | null; verified?: boolean };
  }[];
  items: GemHolder[];
  total: number;
  page: number;
  pageSize: number;
}

export interface VolunteerGems {
  totalGems: number;
  waiting: number;
  activity: GemActivity;
  awards?: { eligible: boolean; missing: { id: string; name: string }[] };
  claims: (GemClaim & {
    clubName: string;
    canReview: boolean;
    canEditGems: boolean;
  })[];
}

// ---------- notifications ----------

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  needsAction: boolean;
  read: boolean;
  createdAt: string;
}

export interface NotificationPage {
  items: NotificationItem[];
  unread: number;
  needsAction: number;
  nextBefore: string | null;
}

export interface AlertSwitch {
  type: string;
  group: string;
  label: string;
  hint: string;
  on: boolean;
  locked: boolean;
}

export interface AlertSettings {
  canEdit: boolean;
  alerts: AlertSwitch[];
}

export interface NotificationChannelSetting {
  channel: "IN_APP" | "EMAIL";
  email: string;
}

// ---------- dashboards ----------

export interface Engagement {
  total: number;
  active: number;
  slowing: number;
  inactive: number;
  slippingSoon: number;
}

export interface AttentionItem {
  kind: string;
  count: number;
  text: string;
  detail?: string | null;
  link: string;
  action?: string;
}

export interface ClubDashboard {
  club: { id: string; name: string; type: ClubType };
  month: string;
  metrics: {
    totalVolunteers: number;
    joinedToday: number;
    projects: number;
    volunteerHours: number;
    volunteerHoursPrev: number;
    newVolunteers: number;
    newVolunteersPrev: number;
  };
  needsAttention: AttentionItem[];
  engagement: Engagement;
  activity: {
    name: string;
    photoUrl: string | null;
    /** Verified tick on the picture. */
    verified?: boolean;
    at: string;
    text: string;
  }[];
  gems: {
    gemsCollected: number;
    claimsApproved: number;
    activePercent: number;
    claimsWaiting: number;
    canReview: boolean;
  };
  projects: {
    id: string;
    title: string | null;
    startAt: string | null;
    format: ProjectFormat | null;
    status: ProjectStatus;
    going: number;
  }[];
}

export interface DistrictDashboard {
  district: { id: string; name: string } | null;
  month: string;
  metrics: {
    plasticKg: number;
    plasticKgPrev: number;
    volunteerHours: number;
    volunteerHoursPrev: number;
    projects: number;
    projectsPrev: number;
    activeVolunteers: number;
    activeVolunteersPrev: number;
  };
  waiting: AttentionItem[];
  waitingTotal: number;
  trend: {
    month: string;
    plasticKg: number;
    volunteerHours: number;
    projects: number;
  }[];
  engagement: Engagement;
  upcoming: {
    id: string;
    title: string | null;
    startAt: string;
    status: ProjectStatus;
    club: { id: string; name: string };
  }[];
  chapterActivity: {
    weeks: string[];
    rows: {
      clubId: string;
      name: string;
      noLeader: boolean;
      deactivated: boolean;
      counts: number[];
      total: number;
    }[];
  };
}

// ---------- chapter messages ----------

export interface ClubMessage {
  id: string;
  /** Null: from the head office to Independent Volunteers. */
  club: { id: string; name: string } | null;
  title: string;
  body: string;
  audience: "ALL" | "GOING";
  project: { id: string; title: string | null; startAt: string | null } | null;
  push: boolean;
  status: "SENT" | "WAITING_APPROVAL" | "REJECTED";
  createdBy: string | null;
  createdAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectReason: string | null;
  sentAt: string | null;
  recipients: number;
  recipientsNow?: number;
}

/** A super admin's message to every Volunteer. The phone fields are null until the alerts are out. */
/** The email to old Volunteers about the new app (super admin). */
export interface OldAppInvites {
  ready: boolean;
  from: string | null;
  on: boolean;
  pausedBecause: string | null;
  testedAt: string | null;
  usable: number;
  joined: number;
  waiting: number;
  optedOut: number;
  sent: number;
  delivered: number;
  problems: number;
  /** Missing until the API is as new as the portal. */
  why?: { noAddress: number; spam: number; other: number };
  today: { sent: number; limit: number };
  /** Where Azure reports deliveries. A secret. */
  reportsUrl: string | null;
  email: { subject: string; html: string };
}

export interface MovementMessage {
  id: string;
  title: string;
  body: string;
  createdBy: string | null;
  sentAt: string;
  recipients: number;
  pushPhones: number | null;
  pushAccepted: number | null;
  pushDoneAt: string | null;
}

export interface MovementMessagesPage {
  /** Who a new message would reach: in the app, and with a phone alert. */
  reach: { volunteers: number; withPhone: number };
  items: MovementMessage[];
}

export interface ClubMessagesPage {
  canSend: boolean;
  canApprove: boolean;
  coordinators: string[];
  items: ClubMessage[];
}

// ---------- Exco / board and blacklist ----------

export type PositionKind = "EXCO" | "BOARD";
export type PositionStatus = "ACTIVE" | "SUSPENDED" | "REMOVED";

export interface VolunteerPosition {
  id: string;
  clubId: string;
  clubName: string;
  term: number;
  kind: PositionKind;
  title: string;
  status: PositionStatus;
  reason: string | null;
}

export interface ClubPosition {
  id: string;
  clubId: string;
  userId: string;
  term: number;
  kind: PositionKind;
  title: string;
  sortOrder: number;
  status: PositionStatus;
  reason: string | null;
  endedAt: string | null;
  createdAt: string;
  name: string | null;
  photoUrl: string | null;
  /** Verified tick on the picture. */
  verified?: boolean;
  phone: string | null;
  email: string | null;
  canRemove?: boolean;
}

export interface ClubPositionsPage {
  clubName: string;
  term: number;
  currentTerm: number;
  terms: number[];
  /** Coordinator and above: also suspend, reinstate and remove anyone. */
  canManage: boolean;
  /** Also a university club's own President. */
  canAppoint?: boolean;
  items: ClubPosition[];
}

export interface BlacklistEntry {
  userId: string;
  name: string | null;
  photoUrl: string | null;
  /** Verified tick on the picture. */
  verified?: boolean;
  /** Order of joining the movement, e.g. ZP24. */
  volunteerNumber?: string | null;
  email: string | null;
  phone: string | null;
  reason: string | null;
  blacklistedAt: string | null;
  blacklistedBy: string | null;
  districtName: string | null;
}

// ---------- project committee and manual points ----------

export interface CommitteeRole {
  id: string;
  userId: string;
  title: string;
  name: string | null;
  photoUrl: string | null;
  /** Verified tick on the picture. */
  verified?: boolean;
  contactPhone: string | null;
}

export interface VolunteerProjectRole {
  id: string;
  title: string;
  projectId: string;
  projectTitle: string | null;
  date: string | null;
  cancelled: boolean;
  clubName: string;
}

export interface BonusAward {
  id: string;
  userId: string;
  name: string | null;
  photoUrl: string | null;
  /** Verified tick on the picture. */
  verified?: boolean;
  phone: string | null;
  /** Null: given by the head office to a Volunteer without a club. */
  club: { id: string; name: string } | null;
  project: { id: string; title: string | null } | null;
  /** What the points are for. Missing on awards from before 25 Dec 2026. */
  projectName?: string | null;
  projectDate?: string | null;
  points: number;
  reason: string;
  /** REVERSED: its project was suspended. */
  status: "ADDED" | "WAITING_APPROVAL" | "REJECTED" | "REVERSED";
  createdAt: string;
  createdBy: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  rejectReason: string | null;
}

// ---------- partners ----------

export type PartnerStatus = "PENDING" | "APPROVED" | "REJECTED";
export type ContributionType =
  "MONEY" | "IN_KIND" | "VENUE" | "MEDIA" | "OTHER";

export interface PartnerFields {
  name: string;
  address: string;
  contactName: string;
  email: string;
  phone: string;
  logoUrl: string | null;
}

export interface Partner extends PartnerFields {
  id: string;
  status: PartnerStatus;
  districtId: string;
  districtName: string | null;
  clubId: string | null;
  pendingChanges: Partial<PartnerFields> | null;
  pendingAt: string | null;
  rejectReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface ProjectPartnerLink {
  id: string;
  partnerId: string | null;
  name: string;
  logoUrl: string | null;
  contributionType: ContributionType | null;
  contribution: string | null;
  contributionValue: number | null;
  status: PartnerStatus;
  rejectReason: string | null;
}

export interface PartnerApprovals {
  partners: Partner[];
  edits: Partner[];
  projectPartners: (ProjectPartnerLink & {
    project: {
      id: string;
      title: string | null;
      startAt: string | null;
      clubName: string;
    };
  })[];
}

export interface CheckInSite {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  checkInRadiusM: number;
}

/** A row of the gem table (what earns gems). */
export interface GemTableActivity {
  id: string;
  key: string | null;
  name: string;
  description: string | null;
  gems: number;
  kind: "CLAIM" | "AUTO";
  compulsory: boolean;
  sortOrder: number;
  archived: boolean;
  removable: boolean;
}

// ---------- Publishing finished projects ----------

export type PublishBrand = "ZEROPLASTIC" | "IMPACT_CENTER";
export type PublishChannel = "FACEBOOK" | "LINKEDIN" | "INSTAGRAM" | "WEBSITE";
export type PublishTextStatus = "WRITING" | "READY" | "FAILED";
export type PublishTab = "READY" | "PUBLISHED" | "NOT_PUBLISHING";

export interface PublishPost {
  id: string;
  brand: PublishBrand;
  channel: PublishChannel;
  /** UNSURE: Make didn't say how it ended, so a person has to look. */
  status: "POSTING" | "POSTED" | "FAILED" | "UNSURE";
  link: string | null;
  error: string | null;
  at: string;
}

export interface PublishListItem {
  projectId: string;
  title: string | null;
  organiser: string;
  startAt: string | null;
  approvedAt: string | null;
  photoUrl: string | null;
  brand: PublishBrand;
  textStatus: PublishTextStatus | null;
  posts: PublishPost[];
}

export interface PublishListPage {
  /** False until the portal is connected to Make. */
  connected: boolean;
  counts: Record<PublishTab, number>;
  total: number;
  page: number;
  pageSize: number;
  items: PublishListItem[];
}

/** What the publisher can change. */
export interface PublishDraft {
  brand: PublishBrand;
  caption: string;
  blogTitle: string;
  blogPost: string;
  photoUrls: string[];
}

export interface PublishDetail extends PublishDraft {
  project: {
    id: string;
    title: string | null;
    organiser: string;
    startAt: string | null;
    locationName: string | null;
    highlights: string | null;
    demo: boolean;
  };
  textStatus: PublishTextStatus | null;
  notPublishing: boolean;
  photoChoices: string[];
  updatedAt: string | null;
  connected: boolean;
  /** The pages connected in Make. Null: Make didn't answer. */
  pages: Array<{ brand: PublishBrand; channel: PublishChannel }> | null;
  posts: PublishPost[];
}
