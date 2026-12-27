"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PhoneIcon, TrendingDownIcon } from "lucide-react";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { VolunteerAvatar } from "@/components/volunteer-badges";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import { clubIds, districtIds, isNational } from "@/lib/access";
import { useAuth } from "@/lib/auth";
import type { ClubListItem } from "@/lib/types";

// Volunteer retention: who is new, active, drifting away or never came, who could lead,
// who often drops out, and which chapters are shrinking.

type Segment =
  | "ACTIVE"
  | "NEW"
  | "NEVER"
  | "INACTIVE_30"
  | "INACTIVE_60"
  | "INACTIVE_90"
  | "POTENTIAL_LEADER"
  | "FREQUENT_CANCELLER";

interface Row {
  userId: string;
  membershipId: string;
  clubId: string;
  chapter: string;
  name: string;
  photoUrl: string | null;
  verified?: boolean;
  phone: string | null;
  joinedAt: string;
  lastAttendedAt: string | null;
  attended90: number;
  noShows90: number;
  cancels90: number;
  reliability: number | null;
  status: Segment;
  flags: Segment[];
}
interface Chapter {
  id: string;
  name: string;
  volunteers: number;
  activeNow: number;
  activeBefore: number;
  change: number | null;
  declining: boolean;
}
interface Data {
  scope: { type: "CLUB" | "DISTRICT" | "NATIONAL"; label: string };
  total: number;
  counts: Record<Segment, number>;
  chapters: Chapter[];
  chapter: Chapter | null;
  volunteers: Row[];
}

const SEGMENTS: { key: Segment; label: string; hint: string; tone: string }[] =
  [
    {
      key: "ACTIVE",
      label: "Active",
      hint: "Took part in the last 30 days",
      tone: "brand",
    },
    {
      key: "NEW",
      label: "New",
      hint: "Joined in the last 30 days, not taken part yet",
      tone: "accent",
    },
    {
      key: "NEVER",
      label: "Never took part",
      hint: "Joined over 30 days ago, never checked in",
      tone: "amber",
    },
    {
      key: "INACTIVE_30",
      label: "Inactive 30+ days",
      hint: "Last took part 30 to 60 days ago",
      tone: "outlined",
    },
    {
      key: "INACTIVE_60",
      label: "Inactive 60+ days",
      hint: "Last took part 60 to 90 days ago",
      tone: "outlined",
    },
    {
      key: "INACTIVE_90",
      label: "Inactive 90+ days",
      hint: "Last took part over 90 days ago",
      tone: "outlined",
    },
    {
      key: "POTENTIAL_LEADER",
      label: "Potential leaders",
      hint: "3+ projects in 90 days, reliable, no Exco/board post yet",
      tone: "navy",
    },
    {
      key: "FREQUENT_CANCELLER",
      label: "Often drop out",
      hint: "3+ no-shows or changed to can't go in 90 days",
      tone: "amber",
    },
  ];
const LABEL = Object.fromEntries(SEGMENTS.map((s) => [s.key, s.label]));

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export function RetentionPage() {
  const { user } = useAuth();
  const { addTo, pickDistricts } = useClubSide();
  const router = useRouter();
  const params = useSearchParams();
  const [districts, setDistricts] = useState<{ id: string; name: string }[]>(
    [],
  );
  const [clubs, setClubs] = useState<ClubListItem[]>([]);
  const [loaded, setLoaded] = useState<{ key: string; data: Data } | null>(
    null,
  );
  const [error, setError] = useState<{ key: string; msg: string } | null>(null);

  const national = user ? isNational(user) : false;
  const myDistricts = user ? districtIds(user) : [];
  const myClubs = user ? clubIds(user) : [];
  const districtLevel = national || myDistricts.length > 0;
  const segment = (params.get("segment") as Segment | null) ?? "INACTIVE_30";
  const clubParam = params.get("clubId");
  const districtParam = params.get("districtId");
  const scopeQs = clubParam
    ? `clubId=${clubParam}`
    : districtParam
      ? `districtId=${districtParam}`
      : districtLevel
        ? national
          ? ""
          : `districtId=${myDistricts[0]}`
        : myClubs[0]
          ? `clubId=${myClubs[0]}`
          : "";
  const scope = new URLSearchParams(scopeQs);
  scope.set("segment", segment);
  const key = (clubParam ? scope : addTo(scope)).toString();

  useEffect(() => {
    if (!user) return;
    if (districtLevel)
      api<{ id: string; name: string }[]>("/portal/districts")
        .then((all) =>
          setDistricts(
            all.filter((d) => national || myDistricts.includes(d.id)),
          ),
        )
        .catch(() => undefined);
    if (!districtLevel && myClubs.length > 1)
      api<ClubListItem[]>("/portal/clubs")
        .then(setClubs)
        .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, districtLevel, national]);

  useEffect(() => {
    if (!user) return;
    let stale = false;
    api<Data>(`/portal/retention?${key}`)
      .then((d) => !stale && setLoaded({ key, data: d }))
      .catch((e) => !stale && setError({ key, msg: errorMessage(e) }));
    return () => {
      stale = true;
    };
  }, [user, key]);

  const data = loaded?.key === key ? loaded.data : null;
  const err = error?.key === key ? error.msg : null;

  const go = (changes: Record<string, string | null>) => {
    const qs = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes))
      if (v) qs.set(k, v);
      else qs.delete(k);
    router.replace(`/retention/?${qs}`);
  };

  const ALL = "all";
  const districtValue = districtParam ?? (national ? ALL : myDistricts[0]);

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <PageHeader
        title="Volunteer retention"
        description={
          data
            ? `${data.scope.label} · ${data.total} Volunteers`
            : "Who is active, who is drifting away, and who could lead."
        }
        actions={
          districtLevel && districts.length > 0 && !clubParam ? (
            <div className="w-[220px]">
              <Select
                value={districtValue}
                onValueChange={(v) =>
                  go({ districtId: v === ALL ? null : v, clubId: null })
                }
              >
                <SelectTrigger aria-label="District">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {national ? (
                    <SelectItem value={ALL}>All districts</SelectItem>
                  ) : null}
                  {pickDistricts(districts, districtParam).map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : !districtLevel && clubs.length > 1 ? (
            <div className="w-[240px]">
              <Select
                value={clubParam ?? myClubs[0]}
                onValueChange={(v) => go({ clubId: v })}
              >
                <SelectTrigger aria-label="Chapter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {clubs.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : clubParam && districtLevel ? (
            <button
              type="button"
              className="text-label-md text-primary underline"
              onClick={() => go({ clubId: null })}
            >
              Back to all chapters
            </button>
          ) : null
        }
      />
      <FormError message={err} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {SEGMENTS.map((s) => (
          <button
            key={s.key}
            type="button"
            title={s.hint}
            onClick={() => go({ segment: s.key })}
            className={`rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary ${
              segment === s.key ? "border-primary ring-2 ring-primary/30" : ""
            }`}
          >
            <p className="text-label-md text-subtle">{s.label}</p>
            <p className="mt-1 text-heading-lg text-contrast">
              {data ? data.counts[s.key] : "–"}
            </p>
            <p className="mt-1 text-body-xs text-subtle">{s.hint}</p>
          </button>
        ))}
      </div>

      {data && data.chapters.length > 0 ? (
        <section className="rounded-xl border bg-card">
          <header className="border-b px-5 py-3">
            <h2 className="text-heading-sm text-contrast">Chapters</h2>
            <p className="text-body-sm text-subtle">
              Volunteers who took part in the last 30 days, against the 30 days
              before. Declining = down by a quarter or more.
            </p>
          </header>
          <ul className="max-h-[420px] divide-y overflow-y-auto">
            {data.chapters.map((c) => (
              <li key={c.id} className="flex items-center gap-4 px-5 py-2.5">
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left text-label-md text-contrast hover:underline"
                  onClick={() => go({ clubId: c.id })}
                >
                  {c.name}
                </button>
                <span className="w-28 text-right text-body-sm text-subtle">
                  {c.volunteers} Volunteers
                </span>
                <span className="w-28 text-right text-body-sm text-contrast">
                  {c.activeNow} active
                  <span className="text-subtle"> (was {c.activeBefore})</span>
                </span>
                <span className="w-28 text-right">
                  {c.declining ? (
                    <Badge data-tone="amber">
                      <TrendingDownIcon /> {c.change}%
                    </Badge>
                  ) : c.change !== null ? (
                    <span className="text-body-sm text-subtle">
                      {c.change > 0 ? "+" : ""}
                      {c.change}%
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data?.chapter ? (
        <p className="text-body-sm text-subtle">
          {data.chapter.activeNow} Volunteers took part in the last 30 days (
          {data.chapter.activeBefore} in the 30 days before).
          {data.chapter.declining ? " This chapter is declining." : ""}
        </p>
      ) : null}

      <section className="rounded-xl border bg-card">
        <h2 className="border-b px-5 py-3 text-heading-sm text-contrast">
          {LABEL[segment]}
        </h2>
        {!data && !err ? (
          <div className="space-y-2 p-5">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : data && data.volunteers.length === 0 ? (
          <p className="p-5 text-body-md text-subtle">No Volunteers here.</p>
        ) : (
          <ul className="divide-y">
            {data?.volunteers.map((v) => (
              <li
                key={v.membershipId}
                className="flex flex-wrap items-center gap-4 px-5 py-3"
              >
                <VolunteerAvatar name={v.name} photoUrl={v.photoUrl} verified={v.verified} />
                <div className="min-w-[180px] flex-1">
                  <Link
                    href={`/volunteers/view/?clubId=${v.clubId}&id=${v.membershipId}`}
                    className="text-label-lg text-contrast hover:underline"
                  >
                    {v.name}
                  </Link>
                  <p className="text-body-sm text-subtle">
                    {v.chapter} · joined {day(v.joinedAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {v.flags.map((f) => (
                    <Badge
                      key={f}
                      data-tone={f === "POTENTIAL_LEADER" ? "navy" : "amber"}
                    >
                      {LABEL[f]}
                    </Badge>
                  ))}
                </div>
                <div className="w-[230px] text-right text-body-sm text-subtle">
                  <p>
                    {v.lastAttendedAt
                      ? `Last took part ${day(v.lastAttendedAt)}`
                      : "Never took part"}
                  </p>
                  <p>
                    {v.attended90} in 90 days
                    {v.noShows90 ? ` · ${v.noShows90} no-show` : ""}
                    {v.noShows90 > 1 ? "s" : ""}
                    {v.cancels90 ? ` · ${v.cancels90} dropped out` : ""}
                  </p>
                </div>
                {v.phone ? (
                  <a
                    href={`tel:${v.phone}`}
                    className="inline-flex items-center gap-1 text-label-md text-primary"
                  >
                    <PhoneIcon className="size-4" /> {v.phone}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
