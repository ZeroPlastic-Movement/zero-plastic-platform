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
