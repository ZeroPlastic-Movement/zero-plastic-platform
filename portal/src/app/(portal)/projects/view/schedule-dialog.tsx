"use client";

import { useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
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
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { LATE_TEXT, losesMarks } from "@/lib/short-notice";
import type { PortalProject } from "@/lib/types";

const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Move the time or place of an approved project. Volunteers going and the District Director are told. */
export function ScheduleDialog({
  project,
  open,
  onOpenChange,
  onDone,
}: {
  project: PortalProject;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onDone: (p: PortalProject) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        {open ? (
          <ScheduleForm
            project={project}
            onCancel={() => onOpenChange(false)}
            onDone={onDone}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ScheduleForm({
  project: p,
  onCancel,
  onDone,
}: {
  project: PortalProject;
  onCancel: () => void;
  onDone: (p: PortalProject) => void;
}) {
  const { user } = useAuth();
  const superAdmin = !!user?.isSuperAdmin;
  const start = p.startAt ? new Date(p.startAt) : null;
  const online = p.format === "ONLINE";
  const [date, setDate] = useState(start ? localDate(start) : "");
  const [time, setTime] = useState(
    start ? `${pad(start.getHours())}:${pad(start.getMinutes())}` : "",
  );
  const [hours, setHours] = useState(
    p.durationMinutes ? String(p.durationMinutes / 60) : "",
  );
  const [place, setPlace] = useState(p.locationName ?? "");
  const [lat, setLat] = useState(p.latitude != null ? String(p.latitude) : "");
  const [lng, setLng] = useState(
    p.longitude != null ? String(p.longitude) : "",
  );
  const [link, setLink] = useState(p.meetingUrl ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const picked = date && time ? new Date(`${date}T${time}`) : null;
  const late =
    !!picked &&
    picked.getTime() !== start?.getTime() &&
    losesMarks(picked, p.inTimeStartAt, superAdmin);

  async function save() {
    const body: Record<string, unknown> = {};
    if (date && time) {
      const iso = new Date(`${date}T${time}`).toISOString();
      if (!start || new Date(iso).getTime() !== start.getTime())
        body.startAt = iso;
    }
    const minutes = Math.round(Number(hours) * 60);
    if (minutes && minutes !== p.durationMinutes)
      body.durationMinutes = minutes;
    if (online) {
      if (link.trim() && link.trim() !== p.meetingUrl)
        body.meetingUrl = link.trim();
    } else {
      if (place.trim() && place.trim() !== p.locationName)
        body.locationName = place.trim();
      if (
        lat &&
        lng &&
        (Number(lat) !== p.latitude || Number(lng) !== p.longitude)
      ) {
        body.latitude = Number(lat);
        body.longitude = Number(lng);
      }
    }
    if (!Object.keys(body).length) {
      setError("Nothing changed yet.");
      return;
    }
    if (note.trim()) body.note = note.trim();
    setBusy(true);
    setError(null);
    try {
      const res = await api<PortalProject>(
        `/portal/projects/${p.id}/schedule`,
        { method: "PUT", body },
      );
      toast.success("Project changed. Volunteers going have been told.");
      onDone(res);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <DialogHeader>
        <DialogTitle className="text-heading-md">
          Change time or place
        </DialogTitle>
        <DialogDescription>
          {p.isNational
            ? "Volunteers who are going get an alert and fresh reminders. The national team and the District Directors who help are told."
            : "Volunteers who are going get an alert and fresh reminders. Your District Director is told and can cancel the project if the change doesn't work."}
        </DialogDescription>
      </DialogHeader>
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-2">
          <Label htmlFor="s-date">Date</Label>
          <Input
            id="s-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="s-time">Start time</Label>
          <Input
            id="s-time"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="s-hours">Hours</Label>
          <Input
            id="s-hours"
            type="number"
            min={0.25}
            max={24}
            step={0.25}
            value={hours}
            onChange={(e) => setHours(e.target.value)}
          />
        </div>
      </div>
      {late ? (
        <p
          className="rounded-sm bg-warning-light px-4 py-3 text-body-sm text-warning"
          role="status"
        >
          {LATE_TEXT}
        </p>
      ) : null}
      {online ? (
        <div className="space-y-2">
          <Label htmlFor="s-link">Meeting link</Label>
          <Input
            id="s-link"
            type="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <Label htmlFor="s-place">Location</Label>
            <Input
              id="s-place"
              value={place}
              onChange={(e) => setPlace(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="s-lat">Latitude</Label>
              <Input
                id="s-lat"
                inputMode="decimal"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="s-lng">Longitude</Label>
              <Input
                id="s-lng"
                inputMode="decimal"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
              />
            </div>
          </div>
        </>
      )}
      <div className="space-y-2">
        <Label htmlFor="s-note">Note for Volunteers (Optional)</Label>
        <Textarea
          id="s-note"
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Moved a day later because of high tide"
        />
      </div>
      {error ? <FormError message={error} /> : null}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={save} disabled={busy}>
          Save and tell Volunteers
        </Button>
      </DialogFooter>
    </div>
  );
}
