import { Badge } from "@/components/ui/badge";
import type { ClubType } from "@/lib/types";

export function ChapterStatusBadge({
  status,
}: {
  status: "ACTIVE" | "DEACTIVATED";
}) {
  return status === "ACTIVE" ? (
    <Badge data-tone="brand">Active</Badge>
  ) : (
    <Badge data-tone="muted">Deactivated</Badge>
  );
}

export function chapterTypeLabel(type: ClubType): string {
  return { UNIVERSITY: "University", SCHOOL: "School", DISTRICT: "District" }[
    type
  ];
}
