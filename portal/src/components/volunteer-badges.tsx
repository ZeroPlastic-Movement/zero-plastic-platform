import { BadgeCheckIcon, GlobeIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { StudentVerifyStatus, VolunteerStatus } from "@/lib/types";

const STATUS: Record<VolunteerStatus, { label: string; tone: string }> = {
  ACTIVE: { label: "Active", tone: "brand" },
  SUSPENDED: { label: "Suspended", tone: "amber" },
  PENDING: { label: "Waiting for approval", tone: "outlined" },
  REJECTED: { label: "Rejected", tone: "accent" },
  REMOVED: { label: "Removed", tone: "muted" },
  LEFT: { label: "Left", tone: "muted" },
};

export function volunteerStatusLabel(status: VolunteerStatus): string {
  return STATUS[status].label;
}

export function VolunteerStatusBadge({ status }: { status: VolunteerStatus }) {
  const s = STATUS[status];
  return <Badge data-tone={s.tone}>{s.label}</Badge>;
}

const VERIFY: Record<StudentVerifyStatus, { label: string; tone: string }> = {
  VERIFIED: { label: "Verified student", tone: "brand" },
  WAITING: { label: "Student ID to check", tone: "amber" },
  NOT_VERIFIED: { label: "Student not verified", tone: "outlined" },
  REJECTED: { label: "Student not verified", tone: "dotted" },
};

export function studentVerifyLabel(status: StudentVerifyStatus): string {
  return VERIFY[status].label;
}

/** University chapters: whether the Volunteer's student profile is verified. */
export function StudentVerifyBadge({ status }: { status: StudentVerifyStatus }) {
  const s = VERIFY[status];
  return <Badge data-tone={s.tone}>{s.label}</Badge>;
}

/** Every Volunteer: verified by taking part in person (or by a student profile), or not yet. */
export function VerifiedBadge({ verified }: { verified: boolean }) {
  return (
    <Badge data-tone={verified ? "brand" : "outlined"}>
      {verified ? "Verified" : "Unverified"}
    </Badge>
  );
}

/** Blue tick for the corner of a profile picture. The parent must be `relative`. */
export function VerifiedTick({ size }: { size: number }) {
  return (
    <span
      title="Verified Volunteer"
      className="absolute -right-0.5 -bottom-0.5"
    >
      <BadgeCheckIcon
        aria-hidden
        className="fill-info text-background"
        style={{ width: size, height: size }}
      />
      <span className="sr-only">Verified Volunteer</span>
    </span>
  );
}

export function VolunteerAvatar({
  name,
  photoUrl,
  verified,
  size = 40,
}: {
  name: string | null;
  photoUrl: string | null;
  verified?: boolean;
  size?: number;
}) {
  return (
    <span
      className="relative inline-flex shrink-0"
      style={{ width: size, height: size }}
    >
      {photoUrl ? (
        // Volunteer photos come from the media bucket; plain img keeps the static export simple.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoUrl}
          alt=""
          width={size}
          height={size}
          className="size-full rounded-full object-cover"
        />
      ) : (
        <span
          aria-hidden
          className="flex size-full items-center justify-center rounded-full bg-muted text-body-sm-strong text-contrast"
        >
          {initialsOf(name)}
        </span>
      )}
      {verified ? (
        <VerifiedTick size={Math.max(16, Math.round(size * 0.36))} />
      ) : null}
    </span>
  );
}

export function volunteerName(v: {
  name: string | null;
  email: string | null;
}): string {
  return v.name?.trim() || v.email || "Volunteer";
}

function initialsOf(name: string | null): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (
    parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")
  ).toUpperCase();
}

export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Next to a Volunteer who isn't from the club that published the project. */
export function ExternalBadge() {
  return (
    <Badge data-tone="info">
      <GlobeIcon />
      External
    </Badge>
  );
}
