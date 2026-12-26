"use client";

import { useState } from "react";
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
import { VolunteerPicker } from "@/components/volunteer-picker";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { volunteerName } from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import type { ClubPosition, ClubVolunteer, PositionKind } from "@/lib/types";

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

const OTHER = "__other__";

export function AppointDialog({
  open,
  clubId,
  officials,
  terms,
  defaultTerm,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  clubId: string;
  /** Officials already on the page: the club's own titles join the list. */
  officials: ClubPosition[];
  terms: number[];
  defaultTerm: number;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [picked, setPicked] = useState<ClubVolunteer | null>(null);
  const [kind, setKind] = useState<PositionKind>("EXCO");
  const [choice, setChoice] = useState("");
  const [ownTitle, setOwnTitle] = useState("");
  const [term, setTerm] = useState(String(defaultTerm));
  const [saving, setSaving] = useState(false);

  function reset() {
    setPicked(null);
    setChoice("");
    setOwnTitle("");
    setKind("EXCO");
  }

  const standard = kind === "EXCO" ? EXCO_TITLES : BOARD_TITLES;
  const titles = [...standard];
  for (const p of officials) {
    if (p.kind !== kind || p.status === "REMOVED") continue;
    if (!titles.some((t) => t.toLowerCase() === p.title.toLowerCase()))
      titles.push(p.title);
  }
  const title = (choice === OTHER ? ownTitle : choice).trim();

  async function save() {
    if (!picked) return;
    setSaving(true);
    try {
      await api(`/portal/clubs/${clubId}/positions`, {
        method: "POST",
        body: {
          userId: picked.userId,
          kind,
          title,
          term: Number(term),
        },
      });
      toast.success(`${volunteerName(picked)} is now ${title}`);
      reset();
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Appoint an official</DialogTitle>
          <DialogDescription>
            Choose the position and term, then the Volunteer. If the position
            isn&apos;t in the list, choose Other and type its title.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="space-y-2">
            <Label>Group</Label>
            <RadioGroup
              value={kind}
              onValueChange={(v) => {
                setKind(v as PositionKind);
                // "Other" and its typed title stay; a listed title belongs to one group.
                if (choice !== OTHER) setChoice("");
              }}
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
              <Label htmlFor="appoint-position">Position</Label>
              <Select value={choice} onValueChange={setChoice}>
                <SelectTrigger id="appoint-position">
                  <SelectValue placeholder="Choose a position" />
                </SelectTrigger>
                <SelectContent>
                  {titles.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                  <SelectItem value={OTHER}>Other (type a title)</SelectItem>
                </SelectContent>
              </Select>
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

          {choice === OTHER ? (
            <div className="space-y-2">
              <Label htmlFor="appoint-title">Position title</Label>
              <Input
                id="appoint-title"
                value={ownTitle}
                maxLength={60}
                placeholder={
                  kind === "EXCO"
                    ? "e.g. Head of Sustainability"
                    : "e.g. Director of Research"
                }
                onChange={(e) => setOwnTitle(e.target.value)}
              />
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="appoint-search">Volunteer</Label>
            <VolunteerPicker
              clubId={clubId}
              picked={picked}
              onPick={setPicked}
              inputId="appoint-search"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!picked || title.length < 2 || saving}
            onClick={() => void save()}
          >
            Appoint
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
