"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { canManageChapters, canPublish } from "./access";
import { api } from "./api";
import type { GroupableClub } from "./clubs";
import { CLUB_SIDES_CHANGED, NOTIFICATIONS_CHANGED } from "./events";
import type { PortalUser } from "./types";

/** Active clubs, or all the others (pending, and deactivated ones). */
export type ClubSide = "active" | "pending";

interface SideNumbers {
  /** Clubs that are open. */
  clubs: number;
  districtIds: string[];
  /** Projects and reports waiting for approval. */
  waiting: number;
}
type Sides = Record<ClubSide, SideNumbers>;

interface ClubSideValue {
  /** False for club leaders: they have no switch and their pages show their own clubs. */
  on: boolean;
  side: ClubSide;
  sides: Sides | null;
  setSide: (side: ClubSide) => void;
  /** Asks the API for the chosen side only. */
  addTo: (qs: URLSearchParams) => URLSearchParams;
  /** The clubs of the chosen side for a dropdown, plus the one that is open now. */
  pick: <T extends GroupableClub>(clubs: T[], keepId?: string | null) => T[];
  /** The districts with a club on the chosen side, plus the one that is open now. */
  pickDistricts: <T extends { id: string }>(
    districts: T[],
    keepId?: string | null,
  ) => T[];
}

const OFF: ClubSideValue = {
  on: false,
  side: "active",
  sides: null,
  setSide: () => undefined,
  addTo: (qs) => qs,
  pick: (clubs) => clubs,
  pickDistricts: (districts) => districts,
};

const ClubSideContext = createContext<ClubSideValue>(OFF);

/**
 * One choice for the whole portal: active or pending clubs. It opens on active clubs, and stays as
 * chosen while moving between pages. `ready` turns true once the pages can load the right side.
 */
export function ClubSideProvider({
  user,
  children,
}: {
  user: PortalUser;
  children: (ready: boolean) => React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const allowed = canManageChapters(user) || canPublish(user);
  const [sides, setSides] = useState<Sides | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<ClubSide | null>(null);
  const [next, setNext] = useState<ClubSide | null>(null);

  useEffect(() => {
    if (!allowed) return;
    const load = () =>
      api<Sides>("/portal/clubs/sides")
        .then((s) => {
          setSides(s);
          // Active, unless there is nothing active to show. Decided once, so it never jumps later.
          setChosen(
            (c) =>
              c ??
              (s.active.clubs === 0 && s.pending.clubs > 0
                ? "pending"
                : "active"),
          );
        })
        // Without the numbers the pages still work, and show every club.
        .catch(() => setFailed(true));
    void load();
    window.addEventListener(CLUB_SIDES_CHANGED, load);
    window.addEventListener(NOTIFICATIONS_CHANGED, load);
    return () => {
      window.removeEventListener(CLUB_SIDES_CHANGED, load);
      window.removeEventListener(NOTIFICATIONS_CHANGED, load);
    };
  }, [allowed]);

  // A club or district in the link belongs to the old side: it goes first, then the side changes.
  const linked = params.has("clubId") || params.has("districtId");
  if (next && !linked) {
    setChosen(next);
    setNext(null);
  }
  const setSide = useCallback(
    (side: ClubSide) => {
      setNext(side);
      if (!linked) return;
      const qs = new URLSearchParams(params.toString());
      for (const key of ["clubId", "districtId", "term"]) qs.delete(key);
      router.replace(`${pathname}${qs.size ? `?${qs}` : ""}`);
    },
    [linked, params, pathname, router],
  );

  const value = useMemo<ClubSideValue>(() => {
    if (!sides || !chosen) return OFF;
    // An empty side shows everything instead of an empty page.
    const orAll = <T,>(some: T[], all: T[]) => (some.length ? some : all);
    return {
      on: true,
      side: chosen,
      sides,
      setSide,
      addTo: (qs) => {
        qs.set("clubs", chosen);
        return qs;
      },
      pick: (clubs, keepId) =>
        orAll(
          clubs.filter(
            (c) =>
              c.id === keepId ||
              Boolean(c.performing && c.status === "ACTIVE") ===
                (chosen === "active"),
          ),
          clubs,
        ),
      pickDistricts: (districts, keepId) =>
        orAll(
          districts.filter(
            (d) => d.id === keepId || sides[chosen].districtIds.includes(d.id),
          ),
          districts,
        ),
    };
  }, [sides, chosen, setSide]);

  return (
    <ClubSideContext.Provider value={value}>
      {children(!allowed || failed || value.on)}
    </ClubSideContext.Provider>
  );
}

export const useClubSide = () => useContext(ClubSideContext);
