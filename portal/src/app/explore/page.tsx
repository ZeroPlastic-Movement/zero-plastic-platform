"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeftIcon,
  CalendarIcon,
  MapPinIcon,
  PhoneIcon,
  UsersIcon,
  VideoIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { hostName } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { ProjectsMap } from "./projects-map";
import type { PublicProject, PublicProjects } from "./types";

type When = "ALL" | "UPCOMING" | "PAST";

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "Asia/Colombo",
      })
    : "Date to be confirmed";

const isLive = (p: PublicProject) =>
  !!p.startAt && new Date(p.startAt).getTime() <= Date.now();

const isPast = (p: PublicProject) =>
  !!p.endAt && new Date(p.endAt).getTime() < Date.now();

/** Public page (no login): projects from the last 7 days and the next 14 on a map. */
export default function ExplorePage() {
  const [data, setData] = useState<PublicProjects | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [when, setWhen] = useState<When>("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    // A shared project link (portal "Share link") opens that project: /explore/?project=<id>.
    const shared = new URLSearchParams(window.location.search).get("project");
    api<PublicProjects>(
      shared
        ? `/public/projects?project=${encodeURIComponent(shared)}`
        : "/public/projects",
      { auth: false },
    )
      .then((d) => {
        setData(d);
        if (shared && d.projects.some((p) => p.id === shared))
          setSelectedId(shared);
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);

  const shown = useMemo(
    () =>
      (data?.projects ?? []).filter((p) =>
        when === "ALL" ? true : when === "PAST" ? isPast(p) : !isPast(p),
      ),
    [data, when],
  );
  const selected = shown.find((p) => p.id === selectedId) ?? null;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex flex-wrap items-center justify-between gap-4 bg-sidebar px-6 py-4">
        <Image
          src="/logo-light.png"
          alt="Zero Plastic Movement"
          width={110}
          height={58}
          priority
        />
        <AppLinks links={data?.appLinks} />
      </header>

      <main className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-6 px-6 py-8">
        <div className="space-y-2">
          <h1 className="text-heading-lg text-contrast">
            Clean-ups and projects near you
          </h1>
          <p className="text-body-md text-muted-foreground">
            Everything our Volunteers did in the last 7 days and everything
            planned for the next 14. Click a dot or a project to see where it
            happens and who to contact. To join a project and earn volunteer
            points, install the app.
          </p>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
          {(
            [
              ["ALL", "All"],
              ["UPCOMING", "Next 14 days"],
              ["PAST", "Last 7 days"],
            ] as const
          ).map(([k, label]) => (
            <Button
              key={k}
              size="sm"
              variant={when === k ? "default" : "outline"}
              aria-pressed={when === k}
              onClick={() => setWhen(k)}
            >
              {label}
            </Button>
          ))}
        </div>

        {error ? (
          <p className="text-body-md text-destructive">{error}</p>
        ) : null}

        <div className="grid flex-1 gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
          <div className="h-[420px] overflow-hidden rounded-lg border lg:h-auto lg:min-h-[600px]">
            {data ? (
              <ProjectsMap
                projects={shown}
                selectedId={selectedId}
                onSelect={setSelectedId}
              />
            ) : (
              <Skeleton className="h-full w-full" />
            )}
          </div>

          <aside className="space-y-3 lg:max-h-[calc(100vh-160px)] lg:overflow-y-auto">
            {selected ? (
              <ProjectDetail
                p={selected}
                onBack={() => setSelectedId(null)}
                links={data?.appLinks}
              />
            ) : !data && !error ? (
              Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-24 w-full" />
              ))
            ) : shown.length === 0 ? (
              <p className="rounded-lg border p-6 text-body-md text-muted-foreground">
                No projects in this period yet.
              </p>
            ) : (
              shown.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className="w-full rounded-lg border bg-card p-4 text-left hover:border-primary focus-visible:outline-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-body-md-strong text-contrast">
                      {p.title}
                    </p>
                    <StatusBadge p={p} />
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-body-sm text-muted-foreground">
                    <CalendarIcon className="size-4" /> {fmtDate(p.startAt)}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-body-sm text-muted-foreground">
                    {p.format === "ONLINE" ? (
                      <>
                        <VideoIcon className="size-4" /> Online
                      </>
                    ) : (
                      <>
                        <MapPinIcon className="size-4" />{" "}
                        {p.locationName ?? "Location to be confirmed"}
                      </>
                    )}
                  </p>
                </button>
              ))
            )}
          </aside>
        </div>
      </main>
      <footer className="px-6 py-6 text-center text-body-sm text-muted-foreground">
        Zero Plastic Movement ·{" "}
        <Link href="/login/" className="text-link hover:underline">
          Chapter leader sign-in
        </Link>
      </footer>
    </div>
  );
}

function StatusBadge({ p }: { p: PublicProject }) {
  if (p.status === "CANCELLED")
    return <Badge data-tone="amber">Cancelled</Badge>;
  if (isPast(p)) return <Badge data-tone="muted">Done</Badge>;
  if (isLive(p)) return <Badge data-tone="navy">Happening now</Badge>;
  return <Badge data-tone="brand">Upcoming</Badge>;
}

function AppLinks({
  links,
}: {
  links?: { ios: string | null; android: string | null };
}) {
  if (!links?.ios && !links?.android) {
    return (
      <p className="text-body-sm text-white/80">
        The Volunteer app is coming soon.
      </p>
    );
  }
  return (
    <div className="flex gap-2">
      {links.android ? (
        <Button asChild size="sm">
          <a href={links.android} target="_blank" rel="noreferrer">
            Get it on Google Play
          </a>
        </Button>
      ) : null}
      {links.ios ? (
        <Button asChild size="sm">
          <a href={links.ios} target="_blank" rel="noreferrer">
            Download on the App Store
          </a>
        </Button>
      ) : null}
    </div>
  );
}

function ProjectDetail({
  p,
  onBack,
  links,
}: {
  p: PublicProject;
  onBack: () => void;
  links?: { ios: string | null; android: string | null };
}) {
  const host = p.isNational
    ? `Organised by ${hostName(p)}`
    : [p.club?.name, p.district?.name].filter(Boolean).join(" · ");
  const mapsUrl =
    p.latitude != null && p.longitude != null
      ? `https://www.google.com/maps/search/?api=1&query=${p.latitude},${p.longitude}`
      : null;
  return (
    <article className="space-y-4 rounded-lg border bg-card p-5">
      <Button variant="ghost" size="sm" onClick={onBack}>
        <ArrowLeftIcon /> All projects
      </Button>
      {p.coverUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={p.coverUrl}
          alt=""
          className="aspect-video w-full rounded-md object-cover"
        />
      ) : null}
      <div className="space-y-1">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-heading-sm text-contrast">{p.title}</h2>
          <StatusBadge p={p} />
        </div>
        <div className="flex items-center gap-2">
          {p.isNational ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/logo-share.png" alt="" className="size-8 rounded-full" />
          ) : null}
          <p className="text-body-sm text-muted-foreground">{host}</p>
        </div>
      </div>
      {p.status === "CANCELLED" && p.cancelNote ? (
        <p className="text-body-sm text-destructive">{p.cancelNote}</p>
      ) : null}
      <dl className="space-y-2 text-body-md">
        <div className="flex gap-2">
          <CalendarIcon className="mt-0.5 size-4 shrink-0" />
          <dd>
            {fmtDate(p.startAt)}
            {p.durationMinutes
              ? ` · ${Math.round((p.durationMinutes / 60) * 10) / 10} h`
              : ""}
          </dd>
        </div>
        <div className="flex gap-2">
          {p.format === "ONLINE" ? (
            <>
              <VideoIcon className="mt-0.5 size-4 shrink-0" />
              <dd>Online. The link is in the app for those going.</dd>
            </>
          ) : (
            <>
              <MapPinIcon className="mt-0.5 size-4 shrink-0" />
              <dd>
                {p.locationName ?? "Location to be confirmed"}
                {p.sites.length ? (
                  <span className="block text-body-sm text-muted-foreground">
                    Also at: {p.sites.map((s) => s.name).join(", ")}
                  </span>
                ) : null}
                {mapsUrl ? (
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="block text-body-sm text-link hover:underline"
                  >
                    Open in Google Maps
                  </a>
                ) : null}
              </dd>
            </>
          )}
        </div>
        {p.familyFriendly || p.transportProvided ? (
          <div className="flex gap-2">
            <UsersIcon className="mt-0.5 size-4 shrink-0" />
            <dd>
              {[
                p.familyFriendly ? "Family-friendly" : null,
                p.transportProvided ? "Transport provided" : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </dd>
          </div>
        ) : null}
      </dl>
      {p.description ? (
        <p className="whitespace-pre-line text-body-md">{p.description}</p>
      ) : null}
      {p.causes.length ? (
        <div className="flex flex-wrap gap-1.5">
          {p.causes.map((c) => (
            <Badge key={c} data-tone="outlined">
              {c}
            </Badge>
          ))}
        </div>
      ) : null}

      <section className="space-y-2">
        <h3 className="text-body-md-strong text-contrast">Who to contact</h3>
        {p.committee.length ? (
          <ul className="space-y-2">
            {p.committee.map((c, i) => (
              <li key={i} className="rounded-md bg-muted px-3 py-2">
                <p className="text-body-md-strong">{c.name ?? "Volunteer"}</p>
                <p className="text-body-sm text-muted-foreground">{c.title}</p>
                {c.contactPhone ? (
                  <a
                    href={`tel:${c.contactPhone}`}
                    className="mt-1 flex items-center gap-1.5 text-body-sm text-link hover:underline"
                  >
                    <PhoneIcon className="size-4" /> {c.contactPhone}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body-sm text-muted-foreground">
            The organizing committee hasn&apos;t been named yet.
          </p>
        )}
      </section>

      {p.partners.length ? (
        <p className="text-body-sm text-muted-foreground">
          With {p.partners.map((x) => x.name).join(", ")}
        </p>
      ) : null}

      {!isPast(p) && p.status !== "CANCELLED" ? (
        <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-4">
          <p className="text-body-md-strong text-contrast">Want to join?</p>
          <p className="text-body-sm">
            Install the Zero Plastic Movement app, sign up and say you&apos;re
            going. You earn volunteer points for the time you&apos;re there.
          </p>
          <AppLinks links={links} />
        </div>
      ) : null}
    </article>
  );
}
