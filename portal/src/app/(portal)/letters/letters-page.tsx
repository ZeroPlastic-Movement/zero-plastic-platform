"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { DownloadIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { VolunteerAvatar } from "@/components/volunteer-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api, downloadFile, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";

// Recommendation letters: Volunteers ask in the app; the chapter's leaders check what the letter
// will say (verified contributions only) and approve or decline.

type Status = "WAITING" | "APPROVED" | "REJECTED";

interface LetterItem {
  id: string;
  number: number;
  purpose: string;
  addressedTo: string | null;
  note: string | null;
  status: Status;
  chapter: string | null;
  leaderNote: string | null;
  rejectReason: string | null;
  signerName: string | null;
  signerTitle: string | null;
  reviewedAt: string | null;
  createdAt: string;
  pdfReady: boolean;
  canReview: boolean;
  volunteer?: {
    name: string;
    email: string | null;
    photoUrl: string | null;
    verified?: boolean;
  };
}

interface LetterDetail extends LetterItem {
  facts: {
    name: string;
    chapter: string;
    memberSince: string | null;
    minutes: number;
    points: number;
    projectCount: number;
    projects: { title: string; date: string | null }[];
    roles: { title: string; project: string }[];
    positions: { title: string; term: number; chapter: string }[];
    gems: number;
  };
  rules: { canAsk: boolean; missing: string[] };
}

const STATUS: Record<Status, { label: string; tone: string }> = {
  WAITING: { label: "Waiting", tone: "amber" },
  APPROVED: { label: "Approved", tone: "brand" },
  REJECTED: { label: "Declined", tone: "muted" },
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export function LettersPage() {
  const { addTo } = useClubSide();
  const router = useRouter();
  const params = useSearchParams();
  const selectedId = params.get("id");
  const [filter, setFilter] = useState<"WAITING" | "ALL">("WAITING");
  const [data, setData] = useState<{
    waiting: number;
    items: LetterItem[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let stale = false;
    const qs = addTo(new URLSearchParams());
    if (filter === "WAITING") qs.set("status", "WAITING");
    api<{ waiting: number; items: LetterItem[] }>(`/portal/letters?${qs}`)
      .then((r) => {
        if (stale) return;
        setData(r);
        setError(null);
      })
      .catch((e) => !stale && setError(errorMessage(e)));
    return () => {
      stale = true;
    };
  }, [filter, tick, addTo]);

  const open = (id: string | null) =>
    router.replace(id ? `/letters/?id=${id}` : "/letters/");

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <PageHeader
        title="Recommendation letters"
        description="Volunteers who meet the rules ask for a letter in the app. The letter is written from verified contributions only. You can add a few words of your own."
      />
      <Tabs
        value={filter}
        onValueChange={(v) => {
          setFilter(v as "WAITING" | "ALL");
          setData(null);
        }}
      >
        <TabsList>
          <TabsTrigger value="WAITING">
            Waiting{data?.waiting ? ` (${data.waiting})` : ""}
          </TabsTrigger>
          <TabsTrigger value="ALL">All</TabsTrigger>
        </TabsList>
      </Tabs>
      {error ? <FormError message={error} /> : null}
      <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
        <div className="space-y-2">
          {!data ? (
            <Skeleton className="h-40 w-full" />
          ) : data.items.length === 0 ? (
            <p className="rounded-md border p-6 text-body-md text-muted-foreground">
              {filter === "WAITING"
                ? "No letters waiting."
                : "No letter requests yet."}
            </p>
          ) : (
            data.items.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => open(l.id)}
                className={`flex w-full items-center gap-3 rounded-md border bg-card p-3 text-left ${selectedId === l.id ? "border-primary" : ""}`}
              >
                <VolunteerAvatar
                  name={l.volunteer?.name ?? "Volunteer"}
                  photoUrl={l.volunteer?.photoUrl ?? null}
                  verified={l.volunteer?.verified}
                  size={36}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-md-strong text-contrast">
                    {l.volunteer?.name}
                  </p>
                  <p className="truncate text-body-sm text-muted-foreground">
                    {l.chapter ?? "No club"} · {l.purpose} · {day(l.createdAt)}
                  </p>
                </div>
                <Badge data-tone={STATUS[l.status].tone}>
                  {STATUS[l.status].label}
                </Badge>
              </button>
            ))
          )}
        </div>
        {selectedId ? (
          <LetterPanel
            key={selectedId}
            id={selectedId}
            onChanged={() => setTick((t) => t + 1)}
          />
        ) : (
          <p className="hidden rounded-md border p-6 text-body-md text-muted-foreground lg:block">
            Pick a request to see what the letter will say.
          </p>
        )}
      </div>
    </div>
  );
}

function LetterPanel({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [l, setL] = useState<LetterDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [declining, setDeclining] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<LetterDetail>(`/portal/letters/${id}`)
      .then(setL)
      .catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);

  async function act(path: string, body: object, done: string) {
    setBusy(true);
    try {
      setL(
        await api<LetterDetail>(`/portal/letters/${id}${path}`, {
          method: "POST",
          body,
        }),
      );
      toast.success(done);
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (error) return <FormError message={error} />;
  if (!l) return <Skeleton className="h-96 w-full" />;
  const f = l.facts;
  const hours = Math.floor(f.minutes / 60);
  return (
    <article className="space-y-5 rounded-md border bg-card p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-heading-md text-contrast">{f.name}</h2>
          <p className="text-body-sm text-muted-foreground">
            {f.chapter || "No club"}
            {f.memberSince ? ` · Volunteer since ${f.memberSince}` : ""}
          </p>
        </div>
        <Badge data-tone={STATUS[l.status].tone}>
          {STATUS[l.status].label}
        </Badge>
      </header>
      <dl className="grid gap-1 text-body-md">
        <div>
          <dt className="inline text-muted-foreground">For: </dt>
          <dd className="inline">{l.purpose}</dd>
        </div>
        <div>
          <dt className="inline text-muted-foreground">Addressed to: </dt>
          <dd className="inline">
            {l.addressedTo || "To whom it may concern"}
          </dd>
        </div>
        {l.note ? (
          <div>
            <dt className="inline text-muted-foreground">
              Volunteer&apos;s note:{" "}
            </dt>
            <dd className="inline">{l.note}</dd>
          </div>
        ) : null}
      </dl>
      <section className="space-y-2 rounded-md bg-muted p-4">
        <h3 className="text-body-md-strong text-contrast">
          What the letter will say (verified)
        </h3>
        <p className="text-body-md">
          {hours} {hours === 1 ? "hour" : "hours"} of volunteering ({f.points}{" "}
          volunteer points) across {f.projectCount}{" "}
          {f.projectCount === 1 ? "project" : "projects"}. {f.gems} gems.
        </p>
        {f.projects.length ? (
          <ul className="list-disc pl-5 text-body-sm">
            {f.projects.slice(0, 8).map((p, i) => (
              <li key={i}>
                {p.title}
                {p.date ? `, ${p.date}` : ""}
              </li>
            ))}
          </ul>
        ) : null}
        {f.roles.length || f.positions.length ? (
          <ul className="list-disc pl-5 text-body-sm">
            {f.roles.map((r, i) => (
              <li key={`r${i}`}>
                {r.title}, {r.project}
              </li>
            ))}
            {f.positions.map((p, i) => (
              <li key={`p${i}`}>
                {p.title}, {p.chapter} ({p.term})
              </li>
            ))}
          </ul>
        ) : null}
        {!l.rules.canAsk && l.status === "WAITING" ? (
          <p className="text-body-sm text-warning">
            No longer meets the rules: {l.rules.missing.join(", ")}.
          </p>
        ) : null}
      </section>

      {l.status === "APPROVED" ? (
        <div className="space-y-2">
          <p className="text-body-md">
            Signed by {l.signerName}, {l.signerTitle}
            {l.reviewedAt ? ` on ${day(l.reviewedAt)}` : ""}.
          </p>
          <Button
            variant="outline"
            onClick={() =>
              downloadFile(
                `/portal/letters/${l.id}/pdf`,
                `letter-${l.number}.pdf`,
              ).catch((e) => toast.error(errorMessage(e)))
            }
          >
            <DownloadIcon /> Download letter
          </Button>
        </div>
      ) : null}
      {l.status === "REJECTED" ? (
        <p className="text-body-md">Declined: {l.rejectReason}</p>
      ) : null}

      {l.canReview ? (
        declining ? (
          <div className="space-y-2">
            <Label htmlFor="letter-reason">
              Why not? The Volunteer sees this.
            </Label>
            <Textarea
              id="letter-reason"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => setDeclining(false)}
                disabled={busy}
              >
                Back
              </Button>
              <Button
                variant="destructive"
                disabled={busy || reason.trim().length < 3}
                onClick={() => act("/reject", { reason }, "Request declined")}
              >
                Decline request
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="letter-note">
              A few words of your own (Optional)
            </Label>
            <Textarea
              id="letter-note"
              rows={3}
              maxLength={1500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Amaya led our largest beach clean-up and trained new Volunteers."
            />
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => setDeclining(true)}
                disabled={busy}
              >
                Decline
              </Button>
              <Button
                disabled={busy}
                onClick={() =>
                  act("/approve", { note }, "Letter approved and sent")
                }
              >
                Approve and sign
              </Button>
            </div>
          </div>
        )
      ) : null}
    </article>
  );
}
