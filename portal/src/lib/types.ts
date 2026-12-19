export type PortalRoleScope = "NATIONAL" | "DISTRICT" | "CLUB";

export interface PortalRole {
  id: string;
  scope: PortalRoleScope;
  scopeId: string | null;
  title: string | null;
  isClubAdmin: boolean;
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
}

export interface PortalTokens {
  accessToken: string;
  refreshToken: string;
}

export interface District {
  id: string;
  name: string;
}

export interface ClubSummary {
  id: string;
  name: string;
  type: "DISTRICT" | "UNIVERSITY";
  status: "ACTIVE" | "DEACTIVATED";
  district: { id: string; name: string };
}

export interface RoleInput {
  scope: PortalRoleScope;
  scopeId?: string | null;
  title?: string | null;
  isClubAdmin?: boolean;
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
}

export interface ClubDetails {
  id: string;
  name: string;
  type: "DISTRICT" | "UNIVERSITY";
  university: string | null;
  status: "ACTIVE" | "DEACTIVATED";
  about: string | null;
  coverUrl: string | null;
  logoUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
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
  | "PENDING"
  | "ACTIVE"
  | "SUSPENDED"
  | "REJECTED"
  | "REMOVED"
  | "LEFT";

export interface ClubVolunteer {
  membershipId: string;
  userId: string;
  status: VolunteerStatus;
  name: string | null;
  photoUrl: string | null;
  email: string | null;
  phone: string | null;
  joinedAt: string | null;
  requestedAt: string;
  decidedAt: string | null;
  faculty: string | null;
  studyYear: number | null;
  universityEmail: string | null;
  previousClubId: string | null;
  previousClubName: string | null;
  reason: string | null;
}

export interface ClubVolunteerPage {
  items: ClubVolunteer[];
  total: number;
  page: number;
  pageSize: number;
  approvalsWaiting: number;
}

export interface ClubVolunteerDetails extends ClubVolunteer {
  club: {
    id: string;
    name: string;
    type: "DISTRICT" | "UNIVERSITY";
    districtId: string;
    status: "ACTIVE" | "DEACTIVATED";
  };
}

export type ProjectStatus =
  | "DRAFT"
  | "PENDING_REVIEW"
  | "APPROVED"
  | "LIVE"
  | "COMPLETED"
  | "REJECTED"
  | "WITHDRAWN"
  | "CANCELLED";

export type ProjectFormat = "IN_PERSON" | "ONLINE";
export type ProjectRejectReason =
  | "BRAND_NOT_ALLOWED"
  | "MISSING_DETAILS"
  | "DATE_OR_LOCATION"
  | "OTHER";
export type ProjectCancelReason =
  | "WEATHER"
  | "LOCATION_NOT_AVAILABLE"
  | "NOT_ENOUGH_VOLUNTEERS"
  | "OTHER";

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
  club: { id: string; name: string; type: "DISTRICT" | "UNIVERSITY" };
  district: { id: string; name: string };
  /** Volunteers going (list only). */
  rsvpCount?: number;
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
  lastSavedStep: number;
  rsvpClosed: boolean;
  submittedAt: string | null;
  approvedAt: string | null;
  cancelledAt: string | null;
  cancelReason: ProjectCancelReason | null;
  cancelNote: string | null;
  partners: Array<{ name: string; logoUrl: string | null }>;
  documents: Array<{ fileName: string; url: string }>;
  latestReview: ProjectReview | null;
  datePassed: boolean;
  daysToEvent: number | null;
  resubmitted: boolean;
  history?: ProjectEvent[];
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
  | "NO_SHOW";

export interface ProjectAttendance {
  checkedInAt: string;
  checkedOutAt: string | null;
  checkOutType: "NORMAL" | "EARLY" | "AUTO" | null;
  markedByLeader: boolean;
  distanceM: number | null;
  minutes: number;
  possiblePoints: number;
}

export interface ProjectVolunteerRow {
  userId: string;
  membershipId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  imageUrl: string | null;
  rsvp: "GOING" | "CANT_GO";
  cantGoReason: string | null;
  rsvpAt: string;
  status: AttendanceStatus | null;
  attendance: ProjectAttendance | null;
}

export interface ProjectVolunteers {
  projectStatus: ProjectStatus;
  format: ProjectFormat | null;
  canMarkHere: boolean;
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
  };
  volunteers: ProjectVolunteerRow[];
}
