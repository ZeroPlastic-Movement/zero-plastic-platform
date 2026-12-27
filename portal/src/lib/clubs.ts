import type { ClubSummary } from "./types";

/** A pending club with this many Volunteers shows as ready to be made active. */
export const CLUB_READY_AT = 30;

export type GroupableClub = Pick<
  ClubSummary,
  "id" | "name" | "type" | "status"
> & { performing?: boolean };

/** Null for club leaders: they aren't told which clubs are active. */
export function groupClubs<T extends GroupableClub>(
  clubs: T[],
): { title: string; clubs: T[] }[] | null {
  if (!clubs.some((c) => c.performing !== undefined)) return null;
  const open = clubs.filter((c) => c.status === "ACTIVE");
  const pending = open.filter((c) => !c.performing);
  return [
    { title: "Active clubs", clubs: open.filter((c) => c.performing) },
    {
      title: "Pending universities",
      clubs: pending.filter((c) => c.type === "UNIVERSITY"),
    },
    {
      title: "Pending schools",
      clubs: pending.filter((c) => c.type === "SCHOOL"),
    },
    {
      title: "Pending districts",
      clubs: pending.filter((c) => c.type === "DISTRICT"),
    },
    {
      title: "Deactivated",
      clubs: clubs.filter((c) => c.status !== "ACTIVE"),
    },
  ].filter((g) => g.clubs.length > 0);
}
