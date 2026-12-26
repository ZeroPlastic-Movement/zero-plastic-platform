"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { TrophyIcon } from "lucide-react";
import { ClubOptions } from "@/components/club-options";
import { FormError } from "@/components/form-error";
import { VolunteerAvatar } from "@/components/volunteer-badges";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import { useAuth } from "@/lib/auth";
import type { ClubListItem } from "@/lib/types";
import { type Candidate, monthLabel, PartBadges } from "./month-page";

// Each chapter's Volunteer of the month is chosen automatically: when the month ends, the
// top-ranked Volunteer who finished the compulsory gem activities wins. Leaders see the ranking.

interface ChapterMonth {
  month: string;
  club: { id: string; name: string };
  ended: boolean;
  winner: {
    userId: string;
    name: string;
    photoUrl: string | null;
    verified?: boolean;
    score: number;
  } | null;
  leading: Candidate | null;
  candidates: Candidate[];
}

export function ChapterMonthView({ defaultMonth }: { defaultMonth: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useAuth();
  const { pick } = useClubSide();
  // Start on the leader's own chapter (not the first of the district's chapters).
  const ownClub = user?.roles.find(
    (r) => r.scope === "CLUB" && r.scopeId,
  )?.scopeId;
  const [loadedClubs, setClubs] = useState<ClubListItem[] | null>(null);
  const [loaded, setLoaded] = useState<{
    key: string;
    data: ChapterMonth;
  } | null>(null);
  const [error, setError] = useState<{ key: string; msg: string } | null>(null);

  useEffect(() => {
    api<ClubListItem[]>("/portal/clubs")
      .then(setClubs)
      .catch(() => setClubs([]));
  }, []);

  const month = params.get("month") ?? defaultMonth;
  const clubs = loadedClubs && pick(loadedClubs, params.get("clubId"));
  const clubId =
    params.get("clubId") ??
    (clubs?.some((c) => c.id === ownClub) ? ownClub : clubs?.[0]?.id) ??
    null;
  const key = `clubId=${clubId}&month=${month}`;

  useEffect(() => {
    if (!clubId) return;
    let stale = false;
    api<ChapterMonth>(`/portal/month/chapter?${key}`)
      .then((d) => !stale && setLoaded({ key, data: d }))
      .catch((e) => !stale && setError({ key, msg: errorMessage(e) }));
    return () => {
      stale = true;
    };
  }, [clubId, key]);

  const data = loaded?.key === key ? loaded.data : null;
  const err = error?.key === key ? error.msg : null;
  const setParam = (k: string, v: string) => {
    const qs = new URLSearchParams(params.toString());
    qs.set(k, v);
    router.replace(`/volunteer-of-the-month/?${qs}`);
  };
  const top = data?.winner ?? data?.leading ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[560px] text-body-md text-subtle">
          Chosen automatically: when the month ends, the chapter&apos;s
          top-ranked Volunteer who finished the compulsory gem activities wins
          and gets a notification.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="month"
            aria-label="Month"
            value={month}
            onChange={(e) =>
              e.target.value && setParam("month", e.target.value)
            }
            className="w-[170px]"
          />
          {clubs && clubs.length > 1 && clubId ? (
            <div className="w-[240px]">
              <Select
                value={clubId}
                onValueChange={(v) => setParam("clubId", v)}
              >
                <SelectTrigger aria-label="Chapter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <ClubOptions clubs={clubs} />
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>
      </div>
      <FormError message={err} />

      {data ? (
        <section className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-5">
          <TrophyIcon className="size-8 text-primary" />
          {top ? (
            <>
              <VolunteerAvatar name={top.name} photoUrl={top.photoUrl} verified={top.verified} />
              <div className="min-w-0 flex-1">
                <p className="text-label-md text-subtle">
                  {data.club.name} · {monthLabel(data.month)} ·{" "}
                  {data.winner ? "Volunteer of the month" : "leading so far"}
                </p>
                <p className="text-heading-sm text-contrast">{top.name}</p>
              </div>
              <span className="text-heading-sm text-contrast">{top.score}</span>
            </>
          ) : (
            <p className="text-body-md text-subtle">
              {data.ended
                ? `No Volunteer of ${data.club.name} qualified in ${monthLabel(data.month)}.`
                : "Nobody qualifies yet this month."}
            </p>
          )}
        </section>
      ) : null}

      <section className="rounded-xl border bg-card">
        <header className="border-b px-5 py-3">
          <h2 className="text-heading-sm text-contrast">
            Ranking for {monthLabel(month)}
          </h2>
          <p className="text-body-sm text-subtle">
            Score out of 100. Each part is compared with the best in the chapter
            that month.
          </p>
        </header>
        {!data && !err ? (
          <div className="space-y-2 p-5">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : data && data.candidates.length === 0 ? (
          <p className="p-5 text-body-md text-subtle">
            No Volunteer did anything that counts in {monthLabel(month)}.
          </p>
        ) : (
          <ol className="divide-y">
            {data?.candidates.map((c, i) => (
              <li
                key={c.userId}
                className="flex flex-wrap items-center gap-4 px-5 py-3"
              >
                <span className="w-6 text-label-md text-subtle">{i + 1}</span>
                <VolunteerAvatar name={c.name} photoUrl={c.photoUrl} verified={c.verified} />
                <p className="min-w-[180px] flex-1 text-label-lg text-contrast">
                  {c.name}
                </p>
                <PartBadges c={c} />
                <span className="w-12 text-right text-heading-sm text-contrast">
                  {c.score}
                </span>
                <span
                  className="w-[130px] text-right text-body-sm text-subtle"
                  title={
                    c.eligible
                      ? undefined
                      : `Still to do: ${c.missing.join(", ")}`
                  }
                >
                  {c.eligible ? "" : "Not eligible yet"}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
