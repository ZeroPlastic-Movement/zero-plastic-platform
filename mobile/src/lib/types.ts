// Shapes returned by the Zero Plastic API (backend/). Only the fields the app uses.

export type VolunteerType = 'SCHOOL_STUDENT' | 'UNIVERSITY_STUDENT' | 'PROFESSIONAL' | 'CORPORATE' | 'OTHER';

export type Me = {
  id: string;
  email: string | null;
  /** Hidden by Apple, or missing. Not sent until the API is updated. */
  needsEmail?: boolean;
  phone: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'BANNED';
  detailsCompleted: boolean;
  /** Verified tick on the profile picture. Missing until the API is updated. */
  verified?: boolean;
  profile: {
    name: string | null;
    /** Printed on the certificate instead of `name`. Null: the certificate prints `name`. */
    certificateName: string | null;
    birthday: string | null;
    imageUrl: string | null;
    volunteerType: VolunteerType | null;
    companyName: string | null;
    skills: string[];
    interests: string[];
    /** Interest university of a Volunteer who isn't a student. */
    interestClub: InterestClub | null;
  } | null;
};

/** Verified Volunteer or not, and how many project check-ins they have. */
export type Verification = { verified: boolean; verifiedAt: string | null; checkIns: number; checkInsNeeded: number };

export type InterestClub = { id: string; name: string; university: string | null; logoUrl: string | null };

export type ClubState = {
  state: 'NONE' | 'ACTIVE' | 'SUSPENDED' | 'PENDING' | 'REJECTED' | 'REMOVED' | 'INDEPENDENT' | 'SCHOOL_REQUESTED';
  current: ClubBrief | null;
  pendingRequest: ClubBrief | null;
  /** The school they typed, waiting for its club. They can be in another club meanwhile. */
  schoolRequest?: { name: string } | null;
  lastDecision: (ClubBrief & { reason: string | null; decidedAt: string | null }) | null;
};

export type ClubBrief = { membershipId: string; clubId: string; clubName: string; clubType: ClubType; status: string };
export type ClubType = 'DISTRICT' | 'SCHOOL' | 'UNIVERSITY';

export type ClubTitle = { title: string; clubName: string; kind: 'EXCO' | 'BOARD'; term: number };
export type Positions = { current: (ClubTitle & { id: string; clubId: string; status: string })[] };

export type District = { id: string; name: string };

export type ClubListItem = {
  id: string;
  name: string;
  type: ClubType;
  university: string | null;
  district: District;
  logoUrl: string | null;
  coverUrl: string | null;
  volunteerCount: number;
};

export type ClubDetails = {
  id: string;
  name: string;
  type: ClubType;
  university: string | null;
  status: string;
  about: string | null;
  coverUrl: string | null;
  logoUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  district: District;
  stats: { volunteers: number; projects: number };
  leaders: { name: string; title: string | null; email: string | null; phone: string | null }[];
};

// SUSPENDED: a District Director found it fake or unethical; shown in red, its points taken back.
export type ProjectStatus = 'APPROVED' | 'LIVE' | 'COMPLETED' | 'CANCELLED' | 'SUSPENDED';
export type MyStatus = 'CANT_GO' | 'GOING' | 'CHECKED_IN' | 'CHECKED_OUT' | 'ATTENDED' | 'LEFT_EARLY' | 'NO_SHOW' | 'NO_CHECK_OUT' | null;

export type Project = {
  id: string;
  status: ProjectStatus;
  title: string;
  coverUrl: string | null;
  description: string | null;
  format: 'IN_PERSON' | 'ONLINE';
  startAt: string;
  endAt: string;
  durationMinutes: number;
  locationName: string | null;
  latitude: number | null;
  longitude: number | null;
  checkInRadiusM: number | null;
  sites: { id: string; name: string; latitude: number; longitude: number; checkInRadiusM: number }[];
  /** Trail projects: check in at the start, check out at this finish point. */
  separateCheckOut?: boolean;
  checkOutPoint?: { name: string | null; latitude: number | null; longitude: number | null; radiusM: number | null } | null;
  fixedPoints: number | null;
  /** 2 = 1 mark a minute (projects from 25 Dec 2026). Missing on older API versions. */
  markingPolicy?: number;
  causes: string[];
  skillsNeeded: string[];
  familyFriendly: boolean;
  transportProvided: boolean;
  transportNote: string | null;
  rsvpClosed: boolean;
  partners: { id: string; name: string; logoUrl: string | null; contribution: string | null }[];
  committee: { id: string; title: string; name: string; photoUrl: string | null; verified?: boolean; contactPhone: string | null }[];
  /** null for national projects (run by the national team, not one club). */
  club: { id: string; name: string; type: ClubType } | null;
  district: District | null;
  hostedByOtherClub: boolean;
  isNational: boolean;
  /** "Organised by …": the chapter, or ZeroPlastic National Movement. Missing on older API versions. */
  organiser?: { kind: 'CHAPTER' | 'NATIONAL'; name: string };
  cancelReason: string | null;
  cancelNote: string | null;
  suspendReason?: string | null;
  meetingUrl: string | null;
  goingCount: number;
  // List rows give a plain status; the details page gives an object.
  myRsvp: 'GOING' | 'CANT_GO' | null | { status: 'GOING' | 'CANT_GO'; cantGoReason: string | null };
};

export type RsvpQuestion = {
  key: string;
  question: string;
  type: 'CHOICE' | 'CONFIRM' | 'NUMBER' | 'TEXT';
  required: boolean;
  options?: { value: string; label: string }[];
  note?: string | null;
};

export type ProjectDetails = Project & {
  myAttendance: {
    checkedInAt: string | null;
    checkedOutAt: string | null;
    checkOutType: 'NORMAL' | 'EARLY' | 'AUTO' | null;
    markedByLeader: boolean;
    distanceM: number | null;
    minutes: number;
    possiblePoints: number;
  } | null;
  myStatus: MyStatus;
  myPoints: { status: 'PENDING' | 'ADDED' | 'SUSPENDED' | string; points: number; minutes: number } | null;
  myFeedback: { rating: number } | null;
  canGiveFeedback: boolean;
  canRsvp: boolean;
  rsvpQuestions: RsvpQuestion[];
  canCheckIn: boolean;
  canCheckOut: boolean;
  joinOpensAt: string | null;
  calendar: { googleUrl: string; icsPath: string };
};

export type MyProjectItem = {
  id: string;
  title: string;
  coverUrl: string | null;
  status: string;
  format: 'IN_PERSON' | 'ONLINE';
  startAt: string;
  durationMinutes: number;
  locationName: string | null;
  chapter: { id: string; name: string };
  upcoming: boolean;
  rsvp: 'GOING' | 'CANT_GO' | null;
  roles: string[];
  attendance: {
    checkedInAt: string | null;
    checkedOutAt: string | null;
    checkOutType?: 'NORMAL' | 'EARLY' | 'AUTO' | null;
    fixedByLeader?: string | null;
    minutes: number | null;
  } | null;
  points: { status: string; points: number } | null;
};

export type Level = { key: string; name: string; min: number; reached?: boolean };

export type OldApp = {
  linked: boolean;
  canAsk: boolean;
  request: { status: 'WAITING' | 'APPROVED' | 'REJECTED'; reason: string | null; createdAt: string } | null;
  points: number;
  projects: number;
  items: { id: string; title: string; date: string | null; points: number; minutes: number; noCheckOut: boolean }[];
};

export type Points = {
  points: number;
  pendingPoints: number;
  hours: number;
  projects: number;
  level: Level;
  nextLevel: (Level & { pointsToGo: number }) | null;
  progressPercent: number;
  levels: Level[];
  certificate: { points: number; /** The name printed on it. */ name: string | null; unlocked: boolean; number: string | null; issuedAt: string | null; showPopup: boolean; withdrawn?: boolean; needsStudentVerification?: boolean };
  suspendedPoints?: number;
  /** First record in the old app when there is one, else the sign-up here. */
  volunteerSince?: string;
  /** Order of joining the movement, e.g. ZP24. Missing on older API versions. */
  volunteerNumber?: string | null;
  /** Projects and marks from the previous app, already counted in the totals. Missing on older API versions. */
  oldApp?: OldApp;
  /** Where the total comes from. Missing on older API versions. */
  breakdown?: { participation: number; contribution: number; extra: number; earlierThisApp: number; oldApp: number };
  history: {
    month: string;
    points: number;
    items: {
      id: string;
      kind: 'PROJECT' | 'BONUS' | string;
      projectId: string | null;
      title: string;
      reason: string | null;
      date: string;
      clubName: string;
      minutes: number;
      points: number;
      status: 'PENDING' | 'ADDED' | 'SUSPENDED' | string;
      suspendReason?: string | null;
      /** The two parts of `points`; null when no split was recorded. */
      participation?: number | null;
      contribution?: number | null;
      committee?: { title: string; rating: number } | null;
    }[];
  }[];
};

export type GemClaim = {
  id: string;
  /** Null: sent without a club, checked by the head office. */
  clubId: string | null;
  activity: { id: string; name: string } | null;
  maxGems: number | null;
  title: string;
  description: string;
  happenedOn: string;
  locationName: string | null;
  photoUrls: string[];
  status: 'WAITING' | 'APPROVED' | 'REJECTED';
  gems: number | null;
  rejectReason: string | null;
  rejectReasonLabel: string | null;
  rejectNote: string | null;
  canResubmit: boolean;
  resubmittedAsId: string | null;
  createdAt: string;
};

export type Gems = { totalGems: number; spentGems: number; spendableGems: number; inReview: number; claims: GemClaim[]; welcomeBonus?: { gems: number; showPopup: boolean } | null };

export type GemActivity = {
  id: string;
  name: string;
  description: string | null;
  gems: number;
  kind: 'AUTO' | 'CLAIM';
  compulsory: boolean;
  timesDone: number;
  done: boolean;
};

export type Notification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  needsAction: boolean;
  read: boolean;
  createdAt: string;
};

export type AlertSwitch = { type: string; group: string; label: string; hint: string; on: boolean; locked: boolean };

export interface FounderMessage {
  id: string;
  kind: 'COMPLAINT' | 'SUGGESTION';
  subject: string;
  body: string;
  attachments: { name: string }[];
  status: string;
  createdAt: string;
  readAt: string | null;
  closedAt: string | null;
}

export interface Letter {
  id: string;
  number: number | null;
  purpose: string;
  addressedTo: string | null;
  note: string | null;
  status: 'WAITING' | 'APPROVED' | 'REJECTED';
  chapter: string | null;
  leaderNote: string | null;
  rejectReason: string | null;
  signerName: string | null;
  signerTitle: string | null;
  reviewedAt: string | null;
  createdAt: string;
  pdfReady: boolean;
}

export interface Letters {
  canAsk: boolean;
  minPoints: number;
  minProjects: number;
  missing: string[];
  waiting: boolean;
  needsStudentVerification?: boolean;
  letters: Letter[];
}

/** Verified student profile (university chapters). */
export type StudentVerification =
  | { required: false; status: 'NOT_NEEDED' }
  | {
      required: boolean;
      status: 'NOT_VERIFIED' | 'WAITING' | 'VERIFIED' | 'REJECTED';
      method: 'UNIVERSITY_EMAIL' | 'STUDENT_ID' | null;
      clubName: string;
      university: string | null;
      emailDomains: string[];
      universityEmail: string | null;
      studentId: string | null;
      askedAt: string | null;
      verifiedAt: string | null;
      reason: string | null;
    };

export interface ChapterVolunteer {
  userId: string;
  name: string;
  photoUrl: string | null;
  verified?: boolean;
}

export interface MonthAward {
  id: string;
  month: string;
  district?: { id: string; name: string };
  chapter?: { id: string; name: string };
  userId: string;
  name: string;
  photoUrl: string | null;
  verified?: boolean;
  note?: string | null;
}

/** One picture to share. `version` changes when the picture does. */
export type ShareCard = { key: 'level' | 'hours' | 'start' | string; label: string; title: string; version: string };
export type ShareInfo = {
  /** Shown once at first sign-in and at each new level. */
  popup: { level: string; title: string; body: string } | null;
  /** What to say when asking for a photo. Null when there is one. Missing until the API is updated. */
  addPhoto?: { title: string; body: string; note: string | null } | null;
  cards: ShareCard[];
};

// ---------- Feed ----------
/** A Volunteer you've met. Never carries a phone, email or birthday. */
export type FeedPerson = { id: string; name: string; imageUrl: string | null; verified: boolean; level: string; marks: number };
export type FeedGroup = { key: string; title: string; date: string | null; people: number; isNew: boolean };
export type FeedNewsItem = {
  id: string;
  type: 'THANKS' | 'WELL_DONE' | 'LEVEL' | 'GOING';
  person: { id: string; name: string; imageUrl: string | null; verified: boolean } | null;
  bold: string;
  text: string;
  detail: string | null;
  projectId: string | null;
  action: { kind: 'THANKS' | 'WELL_DONE' | 'PROJECT'; label: string; doneLabel: string; done: boolean } | null;
};
export type Feed = {
  total: number;
  groups: FeedGroup[];
  people: (FeedPerson & { group: string; committeeWithYou: boolean })[];
  nextOffset: number | null;
  news: { title: string; items: FeedNewsItem[] } | null;
};
export type FeedSearch = { total: number; found: number; items: (FeedPerson & { project: string; date: string | null })[] };
export type FeedProfile = FeedPerson & {
  /** Exco and board titles held now. */
  titles?: ClubTitle[];
  metAt: number;
  committeeWithYou: boolean;
  projectCount: number;
  projects: { key: string; title: string; date: string | null; youWereThere: boolean }[];
  thanks: { label: string; sent: boolean };
};
export type FeedSettings = { show: boolean; lockedByStaff: boolean; startsHidden: boolean; blocked: { id: string; name: string }[] };
