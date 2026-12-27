"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { TrophyIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { VolunteerAvatar } from "@/components/volunteer-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import { districtIds, isNational } from "@/lib/access";
import { useAuth } from "@/lib/auth";

// Volunteer of the month: the District Director picks one Volunteer per district per month
// from a ranked list (participation, reliability, leadership, environment, peer nominations,
// community service). Only Volunteers who finished the compulsory gem activities can win.

interface Parts {
  hours: number;
  reliability: number | null;
  goingCount: number;
  leadership: number;
  gems: number;
  nominations: number;
  goodDeeds: number;
}
export interface Candidate {
  userId: string;
  name: string;
  photoUrl: string | null;
  verified?: boolean;
  chapter: string;
  score: number;
  parts: Parts;
  eligible: boolean;
  missing: string[];
  chapterWinner?: boolean;
}
interface Award {
  id: string;
  month: string;
  district: { id: string; name: string };
  userId: string;
  name: string;
  photoUrl: string | null;
  verified?: boolean;
  note: string | null;
}
interface District {
  id: string;
  name: string;
}

export function lastMonth(): string {
  const sl = new Date(Date.now() + 5.5 * 3600_000);
  const d = new Date(Date.UTC(sl.getUTCFullYear(), sl.getUTCMonth() - 1, 15));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
export const monthLabel = (m: string) =>
  new Date(`${m}-15T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });

export function DistrictMonth() {
  const { user } = useAuth();
  const { addTo, pickDistricts } = useClubSide();
  const router = useRouter();
  const params = useSearchParams();
  const [districts, setDistricts] = useState<District[] | null>(null);
  const [awards, setAwards] = useState<Award[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState<Candidate | null>(null);
  const [defaultMonth] = useState(lastMonth);

  const national = user ? isNational(user) : false;
  const own = user ? districtIds(user) : [];
  const month = params.get("month") ?? defaultMonth;
  const shown = districts
    ? pickDistricts(districts, params.get("districtId"))
    : null;
  const districtId =
    params.get("districtId") ??
    shown?.find((d) => own.includes(d.id))?.id ??
    shown?.find((d) => d.name === "Colombo")?.id ??
    shown?.[0]?.id ??
    null;

  useEffect(() => {
    if (!user) return;
    api<District[]>("/portal/districts")
      .then((all) =>
        setDistricts(all.filter((d) => national || own.includes(d.id))),
      )
      .catch((e) => setError(errorMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, national]);

  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((t) => t + 1), []);
  const key = addTo(
    new URLSearchParams({ districtId: districtId ?? "", month }),
  ).toString();
  const [loaded, setLoaded] = useState<{
    key: string;
    list: Candidate[];
  } | null>(null);
  useEffect(() => {
    if (!districtId) return;
    let stale = false;
    api<{ candidates: Candidate[] }>(`/portal/month/candidates?${key}`)
      .then((r) => {
        if (!stale) setLoaded({ key, list: r.candidates });
      })
      .catch((e) => !stale && setError(errorMessage(e)));
    api<{ awards: Award[] }>(`/portal/month/awards?districtId=${districtId}`)
      .then((r) => !stale && setAwards(r.awards))
      .catch(() => !stale && setAwards([]));
    return () => {
      stale = true;
    };
  }, [districtId, key, tick]);
  const list = loaded?.key === key ? loaded.list : null;

  const setParam = (key: string, value: string) => {
    const qs = new URLSearchParams(params.toString());
    qs.set(key, value);
    router.replace(`/volunteer-of-the-month/?${qs}`);
  };

  const winner = awards?.find((a) => a.month === month) ?? null;
  const history = awards?.filter((a) => a.month !== month) ?? [];

  async function undo(a: Award) {
    try {
      await api(`/portal/month/awards/${a.id}`, { method: "DELETE" });
      toast.success("Choice undone");
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[560px] text-body-md text-subtle">
          The District Director picks one Volunteer for the whole district. Each
          chapter&apos;s own winner is marked.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {
            <>
              <Input
                type="month"
                aria-label="Month"
                value={month}
                onChange={(e) => {
                  setError(null);
                  if (e.target.value) setParam("month", e.target.value);
                }}
                className="w-[170px]"
              />
              {shown && shown.length > 1 && districtId ? (
                <div className="w-[220px]">
                  <Select
                    value={districtId}
                    onValueChange={(v) => {
                      setError(null);
                      setParam("districtId", v);
                    }}
                  >
                    <SelectTrigger aria-label="District">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {shown.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </>
          }
        </div>
      </div>
      <FormError message={error} />

      {winner ? (
        <section className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-5">
          <TrophyIcon className="size-8 text-primary" />
          <VolunteerAvatar name={winner.name} photoUrl={winner.photoUrl} verified={winner.verified} />
          <div className="min-w-0 flex-1">
            <p className="text-label-md text-subtle">
              {monthLabel(month)} · {winner.district.name}
            </p>
            <p className="text-heading-sm text-contrast">{winner.name}</p>
            {winner.note ? (
              <p className="text-body-sm text-subtle">{winner.note}</p>
            ) : null}
          </div>
          <Button variant="outline" onClick={() => undo(winner)}>
            Undo
          </Button>
        </section>
      ) : null}

      <section className="rounded-xl border bg-card">
        <header className="border-b px-5 py-3">
          <h2 className="text-heading-sm text-contrast">
            Candidates for {monthLabel(month)}
          </h2>
          <p className="text-body-sm text-subtle">
            Score out of 100. Each part is compared with the best in the
            district that month.
          </p>
        </header>
        {list === null && !error ? (
          <div className="space-y-2 p-5">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : list && list.length === 0 ? (
          <p className="p-5 text-body-md text-subtle">
            No Volunteer in this district did anything that counts in{" "}
            {monthLabel(month)}.
          </p>
        ) : (
          <ol className="divide-y">
            {list?.map((c, i) => (
              <li
                key={c.userId}
                className="flex flex-wrap items-center gap-4 px-5 py-3"
              >
                <span className="w-6 text-label-md text-subtle">{i + 1}</span>
                <VolunteerAvatar name={c.name} photoUrl={c.photoUrl} verified={c.verified} />
                <div className="min-w-[180px] flex-1">
                  <p className="text-label-lg text-contrast">{c.name}</p>
                  <p className="text-body-sm text-subtle">
                    {c.chapter}
                    {c.chapterWinner ? " · chapter Volunteer of the month" : ""}
                  </p>
                </div>
                <PartBadges c={c} />
                <span className="w-12 text-right text-heading-sm text-contrast">
                  {c.score}
                </span>
                <div className="w-[150px] text-right">
                  {winner ? null : c.eligible ? (
                    <Button size="sm" onClick={() => setPicking(c)}>
                      Choose
                    </Button>
                  ) : (
                    <span
                      className="text-body-sm text-subtle"
                      title={`Still to do: ${c.missing.join(", ")}`}
                    >
                      Not eligible yet
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      {history.length ? (
        <section className="rounded-xl border bg-card">
          <h2 className="border-b px-5 py-3 text-heading-sm text-contrast">
            Earlier winners
          </h2>
          <ul className="divide-y">
            {history.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-5 py-3">
                <VolunteerAvatar
                  name={a.name}
                  photoUrl={a.photoUrl}
                  verified={a.verified}
                  size={32}
                />
                <span className="flex-1 text-label-md text-contrast">
                  {a.name}
                </span>
                <span className="text-body-sm text-subtle">
                  {monthLabel(a.month)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {picking && districtId ? (
        <ChooseDialog
          candidate={picking}
          month={month}
          districtId={districtId}
          onClose={() => setPicking(null)}
          onDone={() => {
            setPicking(null);
            load();
          }}
        />
      ) : null}
    </div>
  );
}

function ChooseDialog({
  candidate,
  month,
  districtId,
  onClose,
  onDone,
}: {
  candidate: Candidate;
  month: string;
  districtId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api("/portal/month/awards", {
        method: "POST",
        body: { month, districtId, userId: candidate.userId, note },
      });
      toast.success(`${candidate.name} is Volunteer of the month`);
      onDone();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="text-heading-md">
            Choose {candidate.name}?
          </DialogTitle>
          <DialogDescription>
            {candidate.name} becomes Volunteer of the month for{" "}
            {monthLabel(month)} and gets a notification in the app.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="month-note">
            Message to the Volunteer (optional)
          </Label>
          <Textarea
            id="month-note"
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            placeholder="For example: thank you for leading the beach clean-up."
          />
        </div>
        <FormError message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            Choose
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PartBadges({ c }: { c: Candidate }) {
  const n = (x: number, word: string) => `${x} ${word}${x === 1 ? "" : "s"}`;
  return (
    <div className="flex flex-wrap gap-1.5 text-body-sm">
      {c.parts.hours ? (
        <Badge data-tone="outlined">{c.parts.hours} h</Badge>
      ) : null}
      {c.parts.reliability !== null ? (
        <Badge data-tone="outlined">
          came to {c.parts.reliability}% of {c.parts.goingCount}
        </Badge>
      ) : null}
      {c.parts.leadership ? (
        <Badge data-tone="outlined">{n(c.parts.leadership, "role")}</Badge>
      ) : null}
      {c.parts.gems ? (
        <Badge data-tone="outlined">{c.parts.gems} gems</Badge>
      ) : null}
      {c.parts.nominations ? (
        <Badge data-tone="accent">{n(c.parts.nominations, "nomination")}</Badge>
      ) : null}
      {c.parts.goodDeeds ? (
        <Badge data-tone="outlined">{n(c.parts.goodDeeds, "good deed")}</Badge>
      ) : null}
    </div>
  );
}
