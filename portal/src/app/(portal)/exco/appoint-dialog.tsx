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
import type { ClubVolunteer, PositionKind } from "@/lib/types";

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
  const [picked, setPicked] = useState<ClubVolunteer | null>(null);
  const [kind, setKind] = useState<PositionKind>("EXCO");
  const [title, setTitle] = useState("");
  const [term, setTerm] = useState(String(defaultTerm));
  const [saving, setSaving] = useState(false);

  function reset() {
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
            <VolunteerPicker
              clubId={clubId}
              picked={picked}
              onPick={setPicked}
              inputId="appoint-search"
            />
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
