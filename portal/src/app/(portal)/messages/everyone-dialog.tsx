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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiError, errorMessage } from "@/lib/api";
import type { MovementMessage, MovementMessagesPage } from "@/lib/types";
import { people } from "./everyone-messages";

/** Write, then check and confirm: a message to everyone can't be taken back. */
export function EveryoneDialog({
  open,
  onOpenChange,
  reach,
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reach: MovementMessagesPage["reach"];
  onSent: () => void;
}) {
  // Kept until the message is sent, so trying again after a lost connection can't send it twice.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [checking, setChecking] = useState(false);
  const [sending, setSending] = useState(false);

  function close(next: boolean) {
    if (sending) return;
    setChecking(false);
    onOpenChange(next);
  }

  function finish() {
    setId(crypto.randomUUID());
    setTitle("");
    setBody("");
    setChecking(false);
    onOpenChange(false);
    onSent();
  }

  async function send() {
    setSending(true);
    try {
      const m = await api<MovementMessage>("/portal/admin/messages", {
        method: "POST",
        body: { id, title: title.trim(), body: body.trim() },
      });
      toast.success(`Sent to ${people(m.recipients)}`);
      finish();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        toast.info(errorMessage(err));
        finish();
      } else toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>
            {checking ? "Check before you send" : "Message all Volunteers"}
          </DialogTitle>
          <DialogDescription>
            {checking
              ? "This goes out straight away and can't be taken back or changed."
              : "Goes to every Volunteer in the app, from every chapter. You can check it before it is sent."}
          </DialogDescription>
        </DialogHeader>
        {checking ? (
          <div className="space-y-4">
            <div className="max-h-[40vh] overflow-y-auto rounded-md border bg-muted p-4">
              <p className="text-body-sm text-muted-foreground">
                ZeroPlastic National Movement
              </p>
              <p className="mt-1 text-body-md-strong break-words text-contrast">
                {title.trim()}
              </p>
              <p className="mt-1 text-body-md break-words whitespace-pre-line text-contrast">
                {body.trim()}
              </p>
            </div>
            <ul className="space-y-1 text-body-md text-contrast">
              <li>
                <strong>{people(reach.volunteers)}</strong> will see it in the
                app.
              </li>
              <li>
                <strong>{reach.withPhone.toLocaleString("en")}</strong> of them
                will get an alert on their phone.
              </li>
            </ul>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="all-title">Title</Label>
              <Input
                id="all-title"
                value={title}
                maxLength={80}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="all-body">Message</Label>
              <Textarea
                id="all-body"
                value={body}
                maxLength={1000}
                rows={6}
                onChange={(e) => setBody(e.target.value)}
              />
              <p className="flex justify-between gap-4 text-body-sm text-muted-foreground">
                <span>
                  Phones show the first lines. Tapping the alert opens the full
                  message.
                </span>
                <span>{body.length}/1000</span>
              </p>
            </div>
          </div>
        )}
        <DialogFooter>
          {checking ? (
            <>
              <Button
                variant="outline"
                disabled={sending}
                onClick={() => setChecking(false)}
              >
                Go back
              </Button>
              <Button disabled={sending} onClick={() => void send()}>
                {sending ? "Sending…" : `Send to ${people(reach.volunteers)}`}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button
                disabled={!title.trim() || !body.trim()}
                onClick={() => setChecking(true)}
              >
                Next
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
