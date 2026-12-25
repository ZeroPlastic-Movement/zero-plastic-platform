"use client";

import { useEffect, useState } from "react";
import { SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VolunteerAvatar, volunteerName } from "@/components/volunteer-badges";
import { api } from "@/lib/api";
import type { ClubVolunteer, ClubVolunteerPage } from "@/lib/types";

/** Search a chapter's active Volunteers (or, for a national project, any chapter's) and pick one. */
export function VolunteerPicker({
  clubId,
  projectId,
  picked,
  onPick,
  inputId,
}: {
  clubId: string | null;
  /** Searches through the project instead (needed for national projects). */
  projectId?: string;
  picked: ClubVolunteer | null;
  onPick: (v: ClubVolunteer | null) => void;
  inputId: string;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<ClubVolunteer[]>([]);

  useEffect(() => {
    if (picked) return;
    let stale = false;
    const qs = new URLSearchParams({ status: "ACTIVE", pageSize: "8" });
    if (q.trim()) qs.set("q", q.trim());
    const t = setTimeout(() => {
      api<ClubVolunteerPage>(
        projectId
          ? `/portal/projects/${projectId}/volunteer-search?${qs}`
          : `/portal/clubs/${clubId}/volunteers?${qs}`,
      )
        .then((r) => !stale && setResults(r.items))
        .catch(() => !stale && setResults([]));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [clubId, projectId, q, picked]);

  if (picked) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-md border p-3">
        <span className="flex items-center gap-3">
          <VolunteerAvatar
            name={picked.name}
            photoUrl={picked.photoUrl}
            verified={picked.verified}
            size={32}
          />
          <span className="text-body-md-strong text-contrast">
            {volunteerName(picked)}
          </span>
        </span>
        <Button variant="outline" size="sm" onClick={() => onPick(null)}>
          Change
        </Button>
      </div>
    );
  }
  return (
    <>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-icon-subtle" />
        <Input
          id={inputId}
          value={q}
          placeholder="Search by name, email or phone"
          style={{ paddingLeft: 36 }}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <ul className="max-h-[220px] overflow-y-auto rounded-md border">
        {results.length ? (
          results.map((v) => (
            <li key={v.userId}>
              <button
                type="button"
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent"
                onClick={() => onPick(v)}
              >
                <VolunteerAvatar
                  name={v.name}
                  photoUrl={v.photoUrl}
                  verified={v.verified}
                  size={28}
                />
                <span className="text-body-md text-contrast">
                  {volunteerName(v)}
                </span>
                <span className="ml-auto text-body-sm text-muted-foreground">
                  {v.phone ?? v.email ?? ""}
                </span>
              </button>
            </li>
          ))
        ) : (
          <li className="px-3 py-4 text-body-sm text-muted-foreground">
            No active Volunteers match.
          </li>
        )}
      </ul>
    </>
  );
}
