"use client";

import { usePathname } from "next/navigation";
import { type ClubSide, useClubSide } from "@/lib/club-side";
import { cn } from "@/lib/utils";

/** Pages whose lists follow the switch. The Chapters page has the same choice, larger, on the page. */
const PAGES = [
  "/dashboard",
  "/projects",
  "/reports",
  "/publish",
  "/volunteers",
  "/gems",
  "/exco",
  "/messages",
  "/meetings",
  "/meetings/exco",
  "/meetings/coordinators",
  "/retention",
  "/volunteer-of-the-month",
  "/letters",
  "/excellence",
];

const SIDES: { key: ClubSide; label: string }[] = [
  { key: "active", label: "Active clubs" },
  { key: "pending", label: "Pending clubs" },
];

/** Top left of the pages that list clubs: active clubs first, pending clubs one click away. */
export function ClubSideSwitch() {
  const pathname = usePathname().replace(/\/$/, "");
  const { on, side, sides, setSide } = useClubSide();
  if (!on || !sides || !PAGES.includes(pathname)) return null;
  return (
    <div
      role="group"
      aria-label="Which clubs to show"
      className="order-last mr-auto mb-3 flex w-full gap-1 overflow-x-auto rounded-md border bg-muted p-1 sm:w-auto xl:order-none xl:mb-0"
    >
      {SIDES.map(({ key, label }) => {
        const { clubs, waiting } = sides[key];
        const chosen = key === side;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={chosen}
            onClick={() => (chosen ? undefined : setSide(key))}
            className={cn(
              "flex min-h-9 items-center gap-2 rounded-sm px-3 text-body-sm-strong whitespace-nowrap transition-colors",
              chosen
                ? "bg-sidebar text-sidebar-foreground"
                : "text-foreground hover:bg-card",
            )}
          >
            <span>
              {label} ({clubs})
            </span>
            {!chosen && waiting > 0 ? (
              <span
                title={`${waiting} to approve`}
                className="rounded-full bg-warning-light px-2 py-0.5 text-body-xs font-semibold text-warning"
              >
                {waiting}
                {/* Between these widths the settings links need the room. */}
                <span className="xl:max-[1400px]:sr-only"> to approve</span>
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
