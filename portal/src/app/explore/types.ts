export interface PublicProject {
  id: string;
  status: string;
  title: string | null;
  coverUrl: string | null;
  description: string | null;
  format: "IN_PERSON" | "ONLINE" | null;
  sdgGoals: number[];
  causes: string[];
  startAt: string | null;
  endAt: string | null;
  durationMinutes: number | null;
  locationName: string | null;
  latitude: number | null;
  longitude: number | null;
  sites: Array<{ name: string; latitude: number; longitude: number }>;
  isNational: boolean;
  /** "Organised by …": the chapter, or ZeroPlastic National Movement. */
  organiser?: { kind: "CHAPTER" | "NATIONAL"; name: string };
  club: { name: string } | null;
  district: { name: string } | null;
  districts: Array<{ name: string }>;
  familyFriendly: boolean;
  transportProvided: boolean;
  partners: Array<{ name: string; logoUrl: string | null }>;
  committee: Array<{
    title: string;
    name: string | null;
    photoUrl: string | null;
    contactPhone: string | null;
  }>;
  cancelNote: string | null;
}

export interface PublicProjects {
  from: string;
  to: string;
  projects: PublicProject[];
  appLinks: { ios: string | null; android: string | null };
}
