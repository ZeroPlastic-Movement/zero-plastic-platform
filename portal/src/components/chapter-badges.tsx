import { Badge } from "@/components/ui/badge";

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

export function chapterTypeLabel(type: "DISTRICT" | "UNIVERSITY"): string {
  return type === "UNIVERSITY" ? "University" : "District";
}
