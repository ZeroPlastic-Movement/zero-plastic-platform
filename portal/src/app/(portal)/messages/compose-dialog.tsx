"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import type { ClubMessage, ProjectPage, PortalProject } from "@/lib/types";

export function ComposeDialog({
  open,
  onOpenChange,
  clubId,
  canApprove,
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null: from the head office to Independent Volunteers. */
  clubId: string | null;
  canApprove: boolean;
  onSent: () => void;
}) {
  const path = clubId
    ? `/portal/clubs/${clubId}/messages`
    : "/portal/volunteers/without-club/messages";
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<"ALL" | "GOING">("ALL");
  const [projectId, setProjectId] = useState("");
  const [push, setPush] = useState(false);
  const [projects, setProjects] = useState<PortalProject[]>([]);
  const [count, setCount] = useState<{ key: string; n: number } | null>(null);
  const audienceKey =
    audience === "GOING" ? (projectId ? `GOING:${projectId}` : "") : "ALL";
  const recipients =
    count && count.key === audienceKey && audienceKey ? count.n : null;
  const [sending, setSending] = useState(false);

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

  useEffect(() => {
    if (!open) return;
    if (!audienceKey) return;
    let stale = false;
    const qs = new URLSearchParams({ audience });
    if (audience === "GOING") qs.set("projectId", projectId);
    api<{ recipients: number }>(`${path}/audience?${qs}`)
      .then((r) => !stale && setCount({ key: audienceKey, n: r.recipients }))
      .catch(() => !stale && setCount(null));
    return () => {
      stale = true;
    };
  }, [open, path, audience, projectId, audienceKey]);

  const ready =
    title.trim() && body.trim() && (audience === "ALL" || projectId);

  async function send() {
    setSending(true);
    try {
      const m = await api<ClubMessage>(path, {
        method: "POST",
        body: {
          title: title.trim(),
          body: body.trim(),
          audience,
          projectId: audience === "GOING" ? projectId : null,
          push,
        },
      });
      toast.success(
        m.status === "SENT"
          ? `Sent to ${m.recipients} volunteer${m.recipients === 1 ? "" : "s"}`
          : "Sent to the coordinator for approval",
      );
      setTitle("");
      setBody("");
      setPush(false);
      setAudience("ALL");
      setProjectId("");
      onOpenChange(false);
      onSent();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>New message</DialogTitle>
          <DialogDescription>
            {clubId
              ? "Goes to your chapter's Volunteers in the app."
              : "Goes to Volunteers without a club, in the app. The sender is ZeroPlastic National Movement."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="msg-title">Title</Label>
            <Input
              id="msg-title"
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Bring gloves on Saturday"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="msg-body">Message</Label>
            <Textarea
              id="msg-body"
              value={body}
              maxLength={1000}
              rows={5}
              onChange={(e) => setBody(e.target.value)}
            />
            <p className="text-right text-body-sm text-muted-foreground">
              {body.length}/1000
            </p>
          </div>
          <div className="space-y-2">
            <Label>Send to</Label>
            <RadioGroup
              value={audience}
              onValueChange={(v) => setAudience(v as "ALL" | "GOING")}
              className="space-y-2"
            >
              <label className="flex items-center gap-3 text-body-md">
                <RadioGroupItem value="ALL" />{" "}
                {clubId
                  ? "All volunteers in the chapter"
                  : "All Independent Volunteers"}
              </label>
              <label className="flex items-center gap-3 text-body-md">
                <RadioGroupItem value="GOING" />{" "}
                {clubId
                  ? "Volunteers going to a project"
                  : "Independent Volunteers going to a project"}
              </label>
            </RadioGroup>
            {audience === "GOING" ? (
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger aria-label="Project">
                  <SelectValue
                    placeholder={
                      projects.length
                        ? "Pick a project"
                        : "No approved projects"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            {recipients !== null ? (
              <p className="text-body-sm text-muted-foreground">
                {recipients} volunteer{recipients === 1 ? "" : "s"} will get it.
              </p>
            ) : null}
          </div>
          <label className="flex items-start gap-3 rounded-md border p-3">
            <Checkbox
              checked={push}
              onCheckedChange={(v) => setPush(v === true)}
              className="mt-0.5"
            />
            <span>
              <span className="block text-body-md-strong text-contrast">
                Also send as a phone push
              </span>
              <span className="block text-body-sm text-muted-foreground">
                {!clubId
                  ? "Goes out straight away. No approval is needed."
                  : canApprove
                    ? "You can approve pushes for this chapter, so it goes out straight away."
                    : "Waits for the chapter's coordinator or advisor to approve. Nothing is sent until then."}
              </span>
            </span>
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!ready || sending} onClick={() => void send()}>
            {push && !canApprove ? "Send for approval" : "Send message"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
