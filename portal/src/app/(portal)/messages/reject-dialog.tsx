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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import type { ClubMessage } from "@/lib/types";

export function RejectDialog({
  message,
  onOpenChange,
  onDone,
}: {
  message: ClubMessage | null;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!message) return;
    setSaving(true);
    try {
      await api(`/portal/messages/${message.id}/reject`, {
        method: "POST",
        body: { reason: reason.trim() },
      });
      toast.success(
        "Message not approved. The chapter's leaders are told why.",
      );
      setReason("");
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={!!message} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reject push message</DialogTitle>
          <DialogDescription>
            “{message?.title}” won&apos;t be sent. Tell the leaders why so they
            can fix it or send it in the app only.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="reject-reason">Reason</Label>
          <Textarea
            id="reject-reason"
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={!reason.trim() || saving}
            onClick={() => void submit()}
          >
            Reject message
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
