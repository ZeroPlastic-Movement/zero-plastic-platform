import { Badge } from "@/components/ui/badge";
import type { VolunteerStatus } from "@/lib/types";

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

export function VolunteerAvatar({
  name,
  photoUrl,
  size = 40,
}: {
  name: string | null;
  photoUrl: string | null;
  size?: number;
}) {
  const text = initialsOf(name);
  if (photoUrl) {
    return (
      // Volunteer photos come from the media bucket; plain img keeps the static export simple.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={photoUrl}
        alt=""
        width={size}
        height={size}
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-muted text-body-sm-strong text-contrast"
      style={{ width: size, height: size }}
    >
      {text}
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
