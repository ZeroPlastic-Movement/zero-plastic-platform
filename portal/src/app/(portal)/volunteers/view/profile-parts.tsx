import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/components/volunteer-badges";
import type {
  Verification,
  VolunteerPosition,
  VolunteerProjectRole,
} from "@/lib/types";

// Pieces of a Volunteer's page, the same for Volunteers in a club and Independent Volunteers.

export const VOLUNTEER_TYPE_LABEL = {
  SCHOOL_STUDENT: "School student",
  UNIVERSITY_STUDENT: "University student",
  PROFESSIONAL: "Professional",
  CORPORATE: "Corporate employee",
  OTHER: "Other",
} as const;

export function verificationText(x: Verification): string {
  if (!x.verified)
    return `Not yet. Checked in at ${x.checkIns} of ${x.checkInsNeeded} projects.`;
  const when = x.verifiedAt ? ` since ${formatDate(x.verifiedAt)}` : "";
  const by = x.verifiedBy ? `, by ${x.verifiedBy}` : "";
  return `Yes${when}${by}.${x.note ? ` Comment: ${x.note}` : ""}`;
}

export function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-contrast">{children}</dd>
    </>
  );
}

export function ActionButton({
  icon: Icon,
  children,
  destructive,
  ...props
}: React.ComponentProps<"button"> & {
  icon: React.ComponentType<{ className?: string }>;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      className={`flex w-full items-center gap-3 rounded-sm px-2 py-2.5 text-left text-body-md hover:bg-accent disabled:opacity-50 ${
        destructive ? "text-destructive" : "text-contrast"
      }`}
      {...props}
    >
      <Icon className="size-5" />
      {children}
    </button>
  );
}

export function sentence(text: string): string {
  return /[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;
}

export function Positions({
  current,
  history,
}: {
  current: VolunteerPosition[];
  history: VolunteerPosition[];
}) {
  if (!current.length && !history.length) {
    return (
      <p className="mt-3 text-body-md text-muted-foreground">
        No Exco or board positions yet.
      </p>
    );
  }
  const row = (p: VolunteerPosition) => (
    <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
      <span className="text-body-md-strong text-contrast">{p.title}</span>
      <span className="text-body-md text-muted-foreground">
        {p.term} {p.kind === "EXCO" ? "Exco" : "board"} · {p.clubName}
      </span>
      {p.status === "SUSPENDED" ? (
        <Badge data-tone="amber">Suspended</Badge>
      ) : p.status === "REMOVED" ? (
        <Badge data-tone="muted">Removed</Badge>
      ) : null}
    </li>
  );
  return (
    <div className="mt-3 space-y-3">
      {current.length ? <ul className="divide-y">{current.map(row)}</ul> : null}
      {history.length ? (
        <>
          <p className="text-label-section text-muted-foreground">History</p>
          <ul className="divide-y">{history.map(row)}</ul>
        </>
      ) : null}
    </div>
  );
}

export function ProjectRoles({ roles }: { roles: VolunteerProjectRole[] }) {
  if (!roles.length) {
    return (
      <p className="mt-3 text-body-md text-muted-foreground">
        No organizing committee roles yet.
      </p>
    );
  }
  return (
    <ul className="mt-3 divide-y">
      {roles.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
          <span className="text-body-md-strong text-contrast">{r.title}</span>
          <a
            href={`/projects/view/?id=${r.projectId}`}
            className="text-body-md text-link hover:underline"
          >
            {r.projectTitle ?? "Untitled project"}
          </a>
          <span className="text-body-sm text-muted-foreground">
            {r.date ? formatDate(r.date) : ""} · {r.clubName}
          </span>
          {r.cancelled ? <Badge data-tone="muted">Cancelled</Badge> : null}
        </li>
      ))}
    </ul>
  );
}
