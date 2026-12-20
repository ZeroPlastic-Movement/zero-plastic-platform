"use client";

import { useEffect, useState } from "react";
import { SearchIcon } from "lucide-react";
import { toast } from "sonner";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { VolunteerAvatar, volunteerName } from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import type {
  ClubVolunteer,
  ClubVolunteerPage,
  PositionKind,
} from "@/lib/types";

const EXCO_TITLES = [
  "President",
  "Vice President",
  "Deputy Vice President",
  "Secretary",
  "Assistant Secretary",
  "Treasurer",
  "Assistant Treasurer",
];
const BOARD_TITLES = [
  "Director of Events",
  "Director of Media",
  "Director of Partnerships",
  "Director of Membership",
];

export function AppointDialog({
  open,
  clubId,
  terms,
  defaultTerm,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  clubId: string;
  terms: number[];
  defaultTerm: number;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<ClubVolunteer[]>([]);
  const [picked, setPicked] = useState<ClubVolunteer | null>(null);
  const [kind, setKind] = useState<PositionKind>("EXCO");
  const [title, setTitle] = useState("");
  const [term, setTerm] = useState(String(defaultTerm));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    const qs = new URLSearchParams({ status: "ACTIVE", pageSize: "8" });
    if (q.trim()) qs.set("q", q.trim());
    const t = setTimeout(() => {
      api<ClubVolunteerPage>(`/portal/clubs/${clubId}/volunteers?${qs}`)
        .then((r) => !stale && setResults(r.items))
        .catch(() => !stale && setResults([]));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [open, clubId, q]);

  function reset() {
    setQ("");
    setPicked(null);
    setTitle("");
    setKind("EXCO");
  }

  async function save() {
    if (!picked) return;
    setSaving(true);
    try {
      await api(`/portal/clubs/${clubId}/positions`, {
        method: "POST",
        body: {
          userId: picked.userId,
          kind,
          title: title.trim(),
          term: Number(term),
        },
      });
      toast.success(`${volunteerName(picked)} is now ${title.trim()}`);
      reset();
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const suggestions = kind === "EXCO" ? EXCO_TITLES : BOARD_TITLES;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Appoint an official</DialogTitle>
          <DialogDescription>
            Pick one of the chapter&apos;s Volunteers. The position shows on
            their profile in the app for the term.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="appoint-search">Volunteer</Label>
            {picked ? (
              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <span className="flex items-center gap-3">
                  <VolunteerAvatar
                    name={picked.name}
                    photoUrl={picked.photoUrl}
                    size={32}
                  />
                  <span className="text-body-md-strong text-contrast">
                    {volunteerName(picked)}
                  </span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPicked(null)}
                >
                  Change
                </Button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-icon-subtle" />
                  <Input
                    id="appoint-search"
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
                          onClick={() => setPicked(v)}
                        >
                          <VolunteerAvatar
                            name={v.name}
                            photoUrl={v.photoUrl}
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
            )}
          </div>

          <div className="space-y-2">
            <Label>Group</Label>
            <RadioGroup
              value={kind}
              onValueChange={(v) => setKind(v as PositionKind)}
              className="flex gap-6"
            >
              <label className="flex items-center gap-2 text-body-md">
                <RadioGroupItem value="EXCO" /> Exco
              </label>
              <label className="flex items-center gap-2 text-body-md">
                <RadioGroupItem value="BOARD" /> Board
              </label>
            </RadioGroup>
          </div>

          <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
            <div className="space-y-2">
              <Label htmlFor="appoint-title">Position</Label>
              <Input
                id="appoint-title"
                list="position-titles"
                value={title}
                maxLength={60}
                placeholder="e.g. Vice President"
                onChange={(e) => setTitle(e.target.value)}
              />
              <datalist id="position-titles">
                {suggestions.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
            <div className="space-y-2">
              <Label>Term</Label>
              <Select value={term} onValueChange={setTerm}>
                <SelectTrigger aria-label="Term">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {terms.map((t) => (
                    <SelectItem key={t} value={String(t)}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!picked || title.trim().length < 2 || saving}
            onClick={() => void save()}
          >
            Appoint
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
