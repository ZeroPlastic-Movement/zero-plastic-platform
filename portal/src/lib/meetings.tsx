// Compulsory meetings: Saturday Exco (chapters) and Sunday Coordinators.

/** Value of `?districtId=` for every district in one list. */
export const ALL_DISTRICTS = "all";

export type MeetingType = "EXCO" | "COORDINATORS";
export type MeetingStatus = "PRESENT" | "REPRESENTED" | "ABSENT" | "EXCUSED";

export interface Tally {
  present: number;
  represented: number;
  absent: number;
  excused: number;
  notRecorded: number;
  held: number;
  rate: number | null;
}

export interface MeetingsOverview {
  type: MeetingType;
  /** Null: every district in one list. */
  district: { id: string; name: string } | null;
  districts: { id: string; name: string }[];
  latestDate: string;
  today: string;
  canRecord: boolean;
  meetings: (Tally & { date: string; recordedBy: string[] })[];
  chapters?: (Tally & {
    clubId: string;
    name: string;
    district: string;
    coordinators: string[];
    last: (MeetingStatus | null)[];
    missedTwoInRow: boolean;
  })[];
  coordinators?: (Tally & {
    portalUserId: string;
    districtId: string;
    name: string;
    chapters: string[];
    last: (MeetingStatus | null)[];
    missedTwoInRow: boolean;
  })[];
}

export interface ExcoMeeting {
  date: string;
  district: { id: string; name: string } | null;
  editDays: number;
  chapters: {
    clubId: string;
    name: string;
    district: string;
    status: MeetingStatus | null;
    canRecord: boolean;
  }[];
}

export interface ExcoClubRecord {
  date: string;
  club: { id: string; name: string; districtId: string };
  term: number;
  canRecord: boolean;
  editDays: number;
  record: {
    status: MeetingStatus;
    representativeUserId: string | null;
    note: string | null;
    recordedBy: string | null;
    updatedAt: string;
  } | null;
  people: {
    userId: string;
    name: string;
    title: string;
    isPresident: boolean;
    present: boolean;
  }[];
  volunteers: { userId: string; name: string }[];
}

export interface CoordinatorsMeeting {
  date: string;
  district: { id: string; name: string } | null;
  canRecord: boolean;
  coordinators: {
    portalUserId: string;
    districtId: string;
    name: string;
    chapters: string[];
    status: MeetingStatus | null;
    note: string | null;
    recordedBy: string | null;
  }[];
}

export interface ClubMeetingRecord extends Tally {
  club: { id: string; name: string };
  term: number;
  history: {
    date: string;
    status: MeetingStatus | null;
    attended: { userId: string; name: string; title: string | null }[];
    representative: { userId: string; name: string; title: string } | null;
    note: string | null;
    recordedBy: { name: string | null; role: string | null } | null;
  }[];
  byPerson: {
    userId: string;
    name: string;
    title: string;
    attended: number;
    missed: number;
    stoodIn: number;
  }[];
}

const LOOK: Record<
  MeetingStatus | "NONE",
  { label: string; letter: string; cls: string }
> = {
  PRESENT: {
    label: "Present",
    letter: "P",
    cls: "bg-success-light text-success",
  },
  REPRESENTED: {
    label: "Represented",
    letter: "R",
    cls: "bg-info-light text-info",
  },
  ABSENT: { label: "Absent", letter: "A", cls: "bg-error-light text-error" },
  EXCUSED: {
    label: "Excused",
    letter: "E",
    cls: "bg-warning-light text-warning",
  },
  NONE: {
    label: "Not recorded",
    letter: "–",
    cls: "bg-muted text-muted-foreground border",
  },
};

export function statusLabel(s: MeetingStatus | null) {
  return LOOK[s ?? "NONE"].label;
}

export function StatusPill({
  status,
  className,
}: {
  status: MeetingStatus | null;
  className?: string;
}) {
  const l = LOOK[status ?? "NONE"];
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-body-sm-strong ${l.cls} ${className ?? ""}`}
    >
      {l.label}
    </span>
  );
}

/** The last few meetings as small letter squares, latest first. */
export function StatusDots({ last }: { last: (MeetingStatus | null)[] }) {
  if (!last.length)
    return (
      <span className="text-body-sm text-muted-foreground">
        No meetings yet
      </span>
    );
  return (
    <span className="inline-flex gap-1">
      {last.map((s, i) => {
        const l = LOOK[s ?? "NONE"];
        return (
          <span
            key={i}
            title={l.label}
            aria-label={l.label}
            className={`inline-flex size-6 items-center justify-center rounded-md text-body-xs font-bold ${l.cls}`}
          >
            {l.letter}
          </span>
        );
      })}
    </span>
  );
}

export function StatusLegend() {
  return (
    <p className="flex flex-wrap gap-4 text-body-sm text-muted-foreground">
      {(["PRESENT", "REPRESENTED", "ABSENT", "EXCUSED"] as const).map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <StatusDots last={[s]} /> {LOOK[s].label}
        </span>
      ))}
    </p>
  );
}

/** "Sat 19 Dec 2026" from "2026-12-19". */
export function meetingDate(iso: string, long = false) {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", {
    timeZone: "UTC",
    weekday: long ? "long" : "short",
    day: "numeric",
    month: long ? "long" : "short",
    year: "numeric",
  });
}

/** The latest date and the 7 meetings before it (one week apart). */
export function recentDates(latest: string, count = 8) {
  const start = new Date(`${latest}T00:00:00Z`).getTime();
  return Array.from({ length: count }, (_, i) =>
    new Date(start - i * 7 * 86400000).toISOString().slice(0, 10),
  );
}

export const rateText = (rate: number | null) =>
  rate === null ? "–" : `${rate}%`;

/** The latest Saturday (Exco) or Sunday (Coordinators) on or before today in Sri Lanka. */
export function latestMeetingDate(type: MeetingType, now = new Date()) {
  const today = new Date(now.getTime() + 330 * 60000)
    .toISOString()
    .slice(0, 10);
  const d = new Date(`${today}T00:00:00Z`);
  const back = (d.getUTCDay() - (type === "EXCO" ? 6 : 0) + 7) % 7;
  return new Date(d.getTime() - back * 86400000).toISOString().slice(0, 10);
}
