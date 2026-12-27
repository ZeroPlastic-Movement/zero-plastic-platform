"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { UserCogIcon } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  canCreateProjects,
  clubIds,
  districtIds,
  isNational,
  isProjectHeadOnly,
  projectIds,
} from "@/lib/access";
import { api } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import { useAuth } from "@/lib/auth";
import type {
  ClubListItem,
  District,
  DistrictDashboard as DD,
} from "@/lib/types";
import { ClubDashboard } from "./club-dashboard";
import { DistrictDashboard } from "./district-dashboard";
import { currentMonth } from "./dashboard-parts";

const ALL = "all";

export function DashboardHome() {
  const { user } = useAuth();
  const { pickDistricts } = useClubSide();
  const router = useRouter();
  const params = useSearchParams();
  const month = params.get("month") ?? currentMonth();
  const [districts, setDistricts] = useState<District[] | null>(null);
  const [clubs, setClubs] = useState<ClubListItem[] | null>(null);
  const [scopeName, setScopeName] = useState<string | null>(null);

  const national = user ? isNational(user) : false;
  const ddDistricts = user ? districtIds(user) : [];
  const ownClubs = user ? clubIds(user) : [];
  // District Directors and the national team get the district view; chapter leaders their chapter.
  const districtView = national || ddDistricts.length > 0;
  const headOnly = user ? isProjectHeadOnly(user) : false;

  // A project head has no chapter or district: their dashboard is their project.
  useEffect(() => {
    if (!user || !headOnly) return;
    const ids = projectIds(user);
    router.replace(
      ids.length === 1 ? `/projects/view/?id=${ids[0]}` : "/projects/",
    );
  }, [user, headOnly, router]);

  useEffect(() => {
    if (!user) return;
    if (districtView && (national || ddDistricts.length > 1)) {
      api<District[]>("/portal/districts")
        .then(setDistricts)
        .catch(() => undefined);
    }
    if (!districtView && ownClubs.length > 0) {
      api<ClubListItem[]>("/portal/clubs")
        .then(setClubs)
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, districtView, national]);

  const setParam = useCallback(
    (key: string, value: string | null) => {
      const qs = new URLSearchParams(params.toString());
      if (value) qs.set(key, value);
      else qs.delete(key);
      router.replace(`/dashboard/?${qs}`);
    },
    [params, router],
  );

  const onLoaded = useCallback(
    (d: DD) =>
      setScopeName(
        d.district ? `${d.district.name} district` : "All districts",
      ),
    [],
  );

  if (!user) return null;
  // "Dr Anjali Silva" is greeted as "Dr Anjali", not "Dr".
  const firstName =
    user.name
      .trim()
      .match(/^(?:(?:dr|prof|rev|ven|mr|mrs|ms)\.?\s+)*\S+/i)?.[0] ?? user.name;
  const districtParam = params.get("districtId");
  const districtId =
    districtParam ?? (national ? null : (ddDistricts[0] ?? null));
  const clubParam = params.get("clubId");
  const clubId =
    clubParam && ownClubs.includes(clubParam) ? clubParam : ownClubs[0];
  const clubName = clubs?.find((c) => c.id === clubId)?.name;

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-heading-lg text-contrast">Hi, {firstName}</h1>
          <p className="mt-1 text-body-md text-subtle">
            {districtView ? (scopeName ?? " ") : (clubName ?? "Your chapter")}
          </p>
        </div>
        {districtView && districts && districts.length > 1 ? (
          <div className="w-[240px]">
            <Select
              value={districtId ?? ALL}
              onValueChange={(v) =>
                setParam("districtId", v === ALL ? null : v)
              }
            >
              <SelectTrigger aria-label="District">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {national ? (
                  <SelectItem value={ALL}>All districts</SelectItem>
                ) : null}
                {pickDistricts(
                  districts.filter(
                    (d) => national || ddDistricts.includes(d.id),
                  ),
                  districtId,
                )
                  .map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        {!districtView && clubs && clubs.length > 1 ? (
          <div className="w-[240px]">
            <Select value={clubId} onValueChange={(v) => setParam("clubId", v)}>
              <SelectTrigger aria-label="Chapter">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {clubs
                  .filter((c) => ownClubs.includes(c.id))
                  .map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </header>

      {districtView ? (
        <DistrictDashboard
          districtId={districtId}
          month={month}
          onMonth={(m) => setParam("month", m)}
          onLoaded={onLoaded}
        />
      ) : clubId ? (
        <ClubDashboard
          clubId={clubId}
          month={month}
          onMonth={(m) => setParam("month", m)}
          canCreate={canCreateProjects(user)}
        />
      ) : (
        <div className="rounded-md border bg-card px-6 py-16 text-center">
          <p className="text-heading-sm text-contrast">
            No chapter or district yet
          </p>
          <p className="mx-auto mt-1 max-w-[460px] text-body-md text-muted-foreground">
            Your dashboard shows here once the super admin gives you a chapter
            or district to manage.
          </p>
          {user.isSuperAdmin ? (
            <Link
              href="/admin/users/"
              className="mt-4 inline-flex items-center gap-2 text-body-md-strong text-link"
            >
              <UserCogIcon className="size-5" /> Portal users
            </Link>
          ) : null}
        </div>
      )}
    </div>
  );
}
