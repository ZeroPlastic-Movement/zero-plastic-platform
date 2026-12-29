"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AwardIcon,
  BookOpenIcon,
  CalendarIcon,
  IdCardIcon,
  ClockIcon,
  GemIcon,
  LinkIcon,
  MailIcon,
  MapIcon,
  ShareIcon,
  StarIcon,
  TrophyIcon,
} from "lucide-react";
import { AppLinks } from "@/components/app-links";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { VerifiedTick } from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import { initials } from "@/lib/utils";

type PublicProfile = {
  code: string;
  url: string;
  name: string;
  photoUrl: string | null;
  verified?: boolean;
  title: string;
  volunteerType: string | null;
  interestUniversity?: { name: string; logoUrl: string | null } | null;
  companyName: string | null;
  bio: string | null;
  skills: string[];
  interests: string[];
  email: string | null;
  volunteerSince: string;
  /** Order of joining, e.g. ZP-00024. */
  volunteerNumber?: string | null;
  club: {
    name: string;
    type: "UNIVERSITY" | "DISTRICT" | "SCHOOL";
    university: string | null;
    logoUrl: string | null;
    district: string;
    joinedAt: string | null;
  } | null;
  stats: {
    points: number;
    hours: number;
    projects: number;
    gems: number;
    level: string;
    certificate: boolean;
  };
  positions: { title: string; clubName: string; kind?: "EXCO" | "BOARD"; term: number; current: boolean }[];
  projectRoles: { title: string; projectTitle: string; date: string | null; clubName: string }[];
  projectsTakenPart: { title: string | null; date: string | null; clubName: string; hours: number; points: number }[];
  awards: { title: string; month: string; district: string }[];
};

const num = (n: number) => n.toLocaleString("en-US");

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Colombo",
      })
    : "";

const fmtMonth = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
};

export function VolunteerProfile() {
  const code = useSearchParams().get("id");
  const [p, setP] = useState<PublicProfile | null>(null);
  const [loadError, setError] = useState<string | null>(null);
  const error = code ? loadError : "This profile link is missing its code.";

  useEffect(() => {
    if (!code) return;
    api<PublicProfile>(`/public/volunteers/${encodeURIComponent(code)}`, { auth: false })
      .then((r) => {
        setP(r);
        document.title = `${r.name} · Zero Plastic Movement Volunteer`;
      })
      .catch((e) => setError(errorMessage(e)));
  }, [code]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex items-center justify-between gap-4 bg-sidebar px-6 py-4">
        <Link href="/explore/">
          <Image src="/logo-light.png" alt="Zero Plastic Movement" width={110} height={58} priority />
        </Link>
        <Button asChild size="sm">
          <Link href="/explore/">See our projects</Link>
        </Button>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 sm:px-6">
        {error ? (
          <div className="space-y-2 rounded-lg border bg-card p-8 text-center">
            <h1 className="text-heading-sm text-contrast">Profile not found</h1>
            <p className="text-body-md text-muted-foreground">
              {error === "Profile not found" ? "This Volunteer profile link is not valid any more." : error}
            </p>
          </div>
        ) : !p ? (
          <>
            <Skeleton className="h-56 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-64 w-full" />
          </>
        ) : (
          <ProfileBody p={p} />
        )}
      </main>

      <footer className="px-6 py-6 text-center text-body-sm text-muted-foreground">
        Zero Plastic Movement · Together for a world without plastic pollution
      </footer>
    </div>
  );
}

function ProfileBody({ p }: { p: PublicProfile }) {
  const [copied, setCopied] = useState(false);
  // Titles held now are on the title card; the Positions list keeps the other terms.
  const titles = p.positions.filter((r) => r.current);
  const otherTerms = p.positions.filter((r) => !r.current);
  const share = async () => {
    const text = `${p.name}, a Volunteer with the Zero Plastic Movement`;
    if (navigator.share) {
      await navigator.share({ title: text, url: p.url }).catch(() => undefined);
      return;
    }
    await navigator.clipboard.writeText(p.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      <section className="overflow-hidden rounded-lg border bg-card">
        <div className="h-20 bg-sidebar" />
        <div className="-mt-12 flex flex-col items-center px-6 pb-6 text-center">
          <div className="relative">
            {p.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={p.photoUrl}
                alt={p.name}
                className="size-24 rounded-full border-4 border-card object-cover"
              />
            ) : (
              <div className="flex size-24 items-center justify-center rounded-full border-4 border-card bg-primary text-heading-md text-primary-foreground">
                {initials(p.name) || "V"}
              </div>
            )}
            {p.verified ? <VerifiedTick size={32} /> : null}
          </div>
          <h1 className="mt-3 text-heading-lg text-contrast">{p.name}</h1>
          {titles.length ? null : <p className="text-body-md text-muted-foreground">{p.title}</p>}
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            <Badge data-tone="navy">{p.stats.level}</Badge>
            {p.verified ? <Badge data-tone="brand">Verified Volunteer</Badge> : null}
            {p.stats.certificate ? <Badge data-tone="brand">Certified Volunteer</Badge> : null}
            {p.volunteerType ? (
              <Badge data-tone="outlined">
                {p.volunteerType}
                {p.companyName ? ` · ${p.companyName}` : ""}
              </Badge>
            ) : null}
          </div>
          {titles.length ? <TitleCard titles={titles} /> : null}
          {p.bio ? <p className="mt-4 max-w-xl whitespace-pre-line text-body-md">{p.bio}</p> : null}
          <div className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-1 text-body-sm text-muted-foreground">
            {p.email ? (
              <a href={`mailto:${p.email}`} className="flex items-center gap-1.5 text-link hover:underline">
                <MailIcon className="size-4" /> {p.email}
              </a>
            ) : null}
            {p.volunteerNumber ? (
              <span className="flex items-center gap-1.5">
                <IdCardIcon className="size-4" /> Volunteer number {p.volunteerNumber}
              </span>
            ) : null}
            <span className="flex items-center gap-1.5">
              <CalendarIcon className="size-4" /> Volunteer since {fmtDate(p.volunteerSince)}
            </span>
          </div>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => void share()}>
            {copied ? <LinkIcon /> : <ShareIcon />} {copied ? "Link copied" : "Share this profile"}
          </Button>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Volunteering in numbers">
        <Stat icon={<StarIcon className="size-5" />} value={num(p.stats.points)} label="Volunteer points" />
        <Stat icon={<ClockIcon className="size-5" />} value={num(p.stats.hours)} label="Hours" />
        <Stat icon={<TrophyIcon className="size-5" />} value={num(p.stats.projects)} label="Projects" />
        <Stat icon={<GemIcon className="size-5" />} value={num(p.stats.gems)} label="Gems" />
      </section>

      {p.club ? (
        <Section title="Club">
          <div className="flex items-center gap-3">
            {p.club.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.club.logoUrl} alt="" className="size-12 rounded-md object-cover" />
            ) : (
              <div className="flex size-12 items-center justify-center rounded-md bg-muted">
                {p.club.type !== "DISTRICT" ? <BookOpenIcon className="size-5" /> : <MapIcon className="size-5" />}
              </div>
            )}
            <div>
              <p className="text-body-md-strong text-contrast">{p.club.name}</p>
              <p className="text-body-sm text-muted-foreground">
                {[p.club.type === "UNIVERSITY" ? (p.club.university ?? "University club") : p.club.type === "SCHOOL" ? "School club" : "District club", `${p.club.district} district`]
                  .filter(Boolean)
                  .join(" · ")}
                {p.club.joinedAt ? ` · Joined ${fmtDate(p.club.joinedAt)}` : ""}
              </p>
            </div>
          </div>
        </Section>
      ) : null}

      {p.interestUniversity ? (
        <Section title="Interest university">
          <div className="flex items-center gap-3">
            {p.interestUniversity.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.interestUniversity.logoUrl} alt="" className="size-12 rounded-md object-cover" />
            ) : (
              <div className="flex size-12 items-center justify-center rounded-md bg-muted">
                <BookOpenIcon className="size-5" />
              </div>
            )}
            <p className="text-body-md-strong text-contrast">{p.interestUniversity.name}</p>
          </div>
        </Section>
      ) : null}

      {p.awards.length ? (
        <Section title="Awards">
          <ul className="space-y-2">
            {p.awards.map((a) => (
              <li key={`${a.month}-${a.district}`} className="flex items-center gap-2 text-body-md">
                <AwardIcon className="size-4 text-primary" /> {a.title}, {fmtMonth(a.month)} · {a.district}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {otherTerms.length ? (
        <Section title="Positions">
          <ul className="divide-y">
            {otherTerms.map((r, i) => (
              <li key={i} className="flex items-start justify-between gap-3 py-2.5">
                <div>
                  <p className="text-body-md-strong text-contrast">{r.title}</p>
                  <p className="text-body-sm text-muted-foreground">{r.clubName}</p>
                </div>
                <Badge data-tone="muted">{r.term}</Badge>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {p.projectRoles.length ? (
        <Section title="Organizing roles">
          <ul className="divide-y">
            {p.projectRoles.map((r, i) => (
              <li key={i} className="py-2.5">
                <p className="text-body-md-strong text-contrast">{r.title}</p>
                <p className="text-body-sm text-muted-foreground">
                  {r.projectTitle} · {r.clubName}
                  {r.date ? ` · ${fmtDate(r.date)}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="Projects taken part in">
        {p.projectsTakenPart.length ? (
          <ul className="divide-y">
            {p.projectsTakenPart.map((r, i) => (
              <li key={i} className="flex items-start justify-between gap-3 py-2.5">
                <div>
                  <p className="text-body-md-strong text-contrast">{r.title ?? "Project"}</p>
                  <p className="text-body-sm text-muted-foreground">
                    {r.clubName}
                    {r.date ? ` · ${fmtDate(r.date)}` : ""}
                  </p>
                </div>
                <p className="shrink-0 text-body-sm text-muted-foreground">
                  {num(r.hours)} h · {num(r.points)} pts
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body-md text-muted-foreground">No approved projects yet.</p>
        )}
      </Section>

      {p.skills.length || p.interests.length ? (
        <Section title="Skills and causes">
          <div className="flex flex-wrap gap-1.5">
            {[...p.skills, ...p.interests].map((s) => (
              <Badge key={s} data-tone="outlined">
                {s}
              </Badge>
            ))}
          </div>
        </Section>
      ) : null}

      <section className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-5 text-center">
        <p className="text-body-md-strong text-contrast">Want to volunteer too?</p>
        <p className="text-body-sm">
          Join a clean-up near you with the ZeroPlastic One app and earn volunteer points for every hour.
        </p>
        <AppLinks className="justify-center" />
        <Button asChild size="sm" variant="outline">
          <Link href="/explore/">Find a project</Link>
        </Button>
      </section>
    </>
  );
}

/** Exco and board titles held now. */
function TitleCard({ titles }: { titles: PublicProfile["positions"] }) {
  return (
    <ul className="mt-4 w-full max-w-md divide-y divide-white/20 rounded-lg bg-sidebar px-4 text-left" aria-label="Exco and board titles">
      {titles.map((t, i) => (
        <li key={i} className="flex items-center gap-3.5 py-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <AwardIcon className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="text-heading-md break-words text-white">{t.title}</p>
            <p className="mt-0.5 text-body-md text-white">{t.clubName}</p>
            <p className="mt-0.5 text-body-sm font-semibold text-sidebar-primary">
              {t.kind === "BOARD" ? "Board" : t.kind === "EXCO" ? "Exco" : "Term"} {t.term}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: string; label: string }) {
  return (
    <div className="rounded-lg border bg-card p-4 text-center">
      <div className="mx-auto flex w-fit text-primary">{icon}</div>
      <p className="mt-1 text-heading-md text-contrast">{value}</p>
      <p className="text-body-sm text-muted-foreground">{label}</p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border bg-card p-5">
      <h2 className="text-heading-sm text-contrast">{title}</h2>
      {children}
    </section>
  );
}
