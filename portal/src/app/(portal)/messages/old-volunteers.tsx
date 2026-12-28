"use client";

import { useEffect, useState } from "react";
import { CopyIcon, MailIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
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
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import type { OldAppInvites } from "@/lib/types";
import { people } from "./everyone-messages";

// The one email to old Volunteers about the new app. Super admin only (the API checks it too).

const URL = "/portal/admin/old-app/invites";
const fmt = (n: number) => n.toLocaleString("en");

export function OldVolunteers() {
  const [data, setData] = useState<OldAppInvites | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let stale = false;
    api<OldAppInvites>(URL)
      .then((d) => {
        if (stale) return;
        setData(d);
        setError(null);
      })
      .catch((err) => !stale && setError(errorMessage(err)));
    return () => {
      stale = true;
    };
  }, [tick]);

  async function run(job: () => Promise<string>) {
    setBusy(true);
    try {
      toast.success(await job());
      setStarting(false);
      setTick((t) => t + 1);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const test = () =>
    run(async () => {
      const r = await api<{ sentTo: string }>(`${URL}/test`, { method: "POST" });
      return `Test email sent to ${r.sentTo}`;
    });
  const turn = (on: boolean) =>
    run(async () => {
      await api(URL, { method: "PUT", body: { on } });
      return on ? "Sending has started" : "Sending is paused";
    });

  if (!data)
    return error ? (
      <FormError message={error} />
    ) : (
      <Skeleton className="h-64 w-full" />
    );

  const stats = [
    { label: "Still to email", value: data.waiting },
    { label: "Emailed", value: data.sent },
    { label: "Arrived", value: data.delivered },
    { label: "Didn't arrive", value: data.problems },
    { label: "Unsubscribed", value: data.optedOut },
    { label: "Already in the app", value: data.joined },
  ];

  return (
    <div className="space-y-6">
      <FormError message={error} />
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border bg-card p-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-heading-sm text-contrast">
              Email old Volunteers about the new app
            </p>
            <Badge data-tone={data.on ? "brand" : "muted"}>
              {data.on ? "Sending" : "Off"}
            </Badge>
          </div>
          <p className="mt-1 text-body-sm text-muted-foreground">
            {!data.ready
              ? "The email service isn't connected yet. Nothing can be sent."
              : data.on
                ? `${fmt(data.today.sent)} of up to ${fmt(data.today.limit)} sent today, between 8 am and 8 pm.`
                : (data.pausedBecause ??
                  (data.testedAt
                    ? "Nothing is being sent. Each person gets this email once."
                    : "Send yourself a test first. Then you can start."))}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={!data.ready || busy}
            onClick={() => void test()}
          >
            <MailIcon /> Send me a test
          </Button>
          {data.on ? (
            <Button disabled={busy} onClick={() => void turn(false)}>
              Pause
            </Button>
          ) : (
            <Button
              disabled={
                !data.ready || !data.testedAt || !data.waiting || busy
              }
              onClick={() => setStarting(true)}
            >
              Start sending
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {stats.map((s) => (
          <div key={s.label} className="rounded-md border bg-card p-4">
            <p className="text-number-md text-contrast">{fmt(s.value)}</p>
            <p className="mt-1 text-body-sm">{s.label}</p>
          </div>
        ))}
      </div>

      {data.problems && data.why ? (
        <p className="text-body-sm text-muted-foreground">
          Why {data.problems === 1 ? "it" : "they"} didn&apos;t arrive:{" "}
          {[
            data.why.noAddress &&
              `${fmt(data.why.noAddress)} address no longer works`,
            data.why.spam && `${fmt(data.why.spam)} treated as spam`,
            data.why.other && `${fmt(data.why.other)} other reason`,
          ]
            .filter(Boolean)
            .join(", ")}
          .
        </p>
      ) : null}

      <div className="overflow-hidden rounded-md border bg-card">
        <div className="border-b p-5">
          <p className="text-body-sm text-muted-foreground">
            The email, as Volunteers see it
          </p>
          <p className="mt-1 text-body-md-strong text-contrast">
            {data.email.subject}
          </p>
        </div>
        <iframe
          title="The email"
          sandbox=""
          srcDoc={data.email.html}
          className="h-[640px] w-full bg-white"
        />
      </div>

      {data.reportsUrl ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border bg-card p-5">
          <p className="min-w-0 flex-1 text-body-sm text-muted-foreground">
            Setup: Azure needs this address to report which emails arrived. Keep
            it private.
          </p>
          <Button
            variant="outline"
            onClick={() =>
              void navigator.clipboard
                .writeText(data.reportsUrl!)
                .then(() => toast.success("Address copied"))
                .catch(() => toast.error("Couldn't copy the address."))
            }
          >
            <CopyIcon /> Copy address
          </Button>
        </div>
      ) : null}

      <Dialog open={starting} onOpenChange={(o) => !busy && setStarting(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start emailing {people(data.waiting)}?</DialogTitle>
            <DialogDescription>
              Up to {fmt(data.today.limit)} go out today, then more each day.
              You can pause at any time, but emails already sent can&apos;t be
              taken back.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setStarting(false)}
            >
              Not yet
            </Button>
            <Button disabled={busy} onClick={() => void turn(true)}>
              Start sending
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
