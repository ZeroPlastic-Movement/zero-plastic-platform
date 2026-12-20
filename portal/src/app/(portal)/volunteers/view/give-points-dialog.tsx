"use client";

import { useEffect, useState } from "react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import type { PortalProject, ProjectPage } from "@/lib/types";

const APPROVAL_OVER = 100;
const NONE = "none";

export function GivePointsDialog({
  open,
  clubId,
  userId,
  name,
  districtLevel,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  clubId: string;
  userId: string;
  name: string;
  /** District Directors add any amount at once. */
  districtLevel: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [points, setPoints] = useState("");
  const [reason, setReason] = useState("");
  const [projectId, setProjectId] = useState(NONE);
  const [projects, setProjects] = useState<PortalProject[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    api<ProjectPage>(`/portal/projects?clubId=${clubId}&pageSize=100`)
      .then((p) =>
        setProjects(
          p.items.filter((x) =>
            ["APPROVED", "LIVE", "COMPLETED"].includes(x.status),
          ),
        ),
      )
      .catch(() => setProjects([]));
  }, [open, clubId]);

  const n = Number(points);
  const valid = Number.isInteger(n) && n >= 1 && reason.trim().length >= 3;
  const waits = !districtLevel && n > APPROVAL_OVER;

  async function save() {
    setSaving(true);
    try {
      const res = await api<{ status: string }>(
        `/portal/clubs/${clubId}/bonus-points`,
        {
          method: "POST",
          body: {
            userId,
            points: n,
            reason: reason.trim(),
            projectId: projectId === NONE ? null : projectId,
          },
        },
      );
      toast.success(
        res.status === "ADDED"
          ? `${n} points added for ${name}`
          : `Sent to the District Director to approve ${n} points`,
      );
      setPoints("");
      setReason("");
      setProjectId(NONE);
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Give points to {name}</DialogTitle>
          <DialogDescription>
            For work that attendance doesn&apos;t count, such as organizing,
            design or hosting a webinar.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[120px_1fr]">
            <div className="space-y-2">
              <Label htmlFor="bonus-points">Points</Label>
              <Input
                id="bonus-points"
                inputMode="numeric"
                value={points}
                onChange={(e) => setPoints(e.target.value.replace(/\D/g, ""))}
              />
            </div>
            <div className="space-y-2">
              <Label>Project (optional)</Label>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger aria-label="Project">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No project</SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.title ?? "Untitled project"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="bonus-reason">Reason</Label>
            <Textarea
              id="bonus-reason"
              value={reason}
              maxLength={300}
              placeholder="e.g. Designed the webinar posters and questions"
              onChange={(e) => setReason(e.target.value)}
            />
            <p className="text-body-sm text-muted-foreground">
              The Volunteer sees this reason in their points history.
            </p>
          </div>
          {waits ? (
            <p className="rounded-sm bg-warning-light px-3 py-2 text-body-sm text-contrast">
              More than {APPROVAL_OVER} points needs the District
              Director&apos;s approval. They show as pending until then.
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!valid || saving} onClick={() => void save()}>
            {waits ? "Send for approval" : "Give points"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
