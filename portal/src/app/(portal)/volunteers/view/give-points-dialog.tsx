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
/** Today in the viewer's time zone, as a date input writes it. */
const today = () => new Date().toLocaleDateString("en-CA");
const OTHER = "other";

export function GivePointsDialog({
  open,
  clubId,
  userId,
  name,
  districtLevel,
  onOpenChange,
  onDone,
  children,
}: {
  open: boolean;
  /** Null: a Volunteer without a club, given by the head office. */
  clubId: string | null;
  userId: string;
  name: string;
  /** District Directors add any amount at once. */
  districtLevel: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
  children?: React.ReactNode;
}) {
  const [points, setPoints] = useState("");
  const [reason, setReason] = useState("");
  const [projectId, setProjectId] = useState("");
  const [projectName, setProjectName] = useState("");
  const [projectDate, setProjectDate] = useState("");
  const [projects, setProjects] = useState<PortalProject[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    api<ProjectPage>(
      `/portal/projects?pageSize=100${clubId ? `&clubId=${clubId}` : ""}`,
    )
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
  const valid =
    Number.isInteger(n) &&
    n >= 1 &&
    reason.trim().length >= 3 &&
    (projectId === OTHER
      ? projectName.trim().length >= 3 &&
        !!projectDate &&
        projectDate <= today()
      : !!projectId);
  const waits = !districtLevel && n > APPROVAL_OVER;

  async function save() {
    setSaving(true);
    try {
      const res = await api<{ status: string }>(
        clubId
          ? `/portal/clubs/${clubId}/bonus-points`
          : `/portal/volunteers/${userId}/bonus-points`,
        {
          method: "POST",
          body: {
            userId,
            points: n,
            reason: reason.trim(),
            ...(projectId === OTHER
              ? { projectName: projectName.trim(), projectDate }
              : { projectId }),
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
      setProjectId("");
      setProjectName("");
      setProjectDate("");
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
            For work that attendance doesn&apos;t count, such as organizing or
            design, and for marks missing from the old app. Check the old app
            records or ask for proof first.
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
              <Label>Project</Label>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger aria-label="Project">
                  <SelectValue placeholder="Pick a project" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={OTHER}>
                    Not in the list (old or outside project)
                  </SelectItem>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.title ?? "Untitled project"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {projectId === OTHER ? (
            <div className="grid gap-4 sm:grid-cols-[1fr_170px]">
              <div className="space-y-2">
                <Label htmlFor="bonus-project">Project name</Label>
                <Input
                  id="bonus-project"
                  value={projectName}
                  maxLength={160}
                  onChange={(e) => setProjectName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="bonus-date">Project date</Label>
                <Input
                  id="bonus-date"
                  type="date"
                  value={projectDate}
                  max={today()}
                  onChange={(e) => setProjectDate(e.target.value)}
                />
              </div>
            </div>
          ) : null}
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
              The Volunteer sees the project, date and reason in their points
              history. Leaders also see your name.
            </p>
          </div>
          {waits ? (
            <p className="rounded-sm bg-warning-light px-3 py-2 text-body-sm text-contrast">
              More than {APPROVAL_OVER} points needs the District
              Director&apos;s approval. They show as pending until then.
            </p>
          ) : null}
          {children}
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
