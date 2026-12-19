"use client";

import { useEffect, useState } from "react";
import { CopyIcon, FlaskConicalIcon } from "lucide-react";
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
import { api, errorMessage } from "@/lib/api";

interface DemoAccount {
  name: string;
  email: string;
  role: string;
}

interface DemoStatus {
  exists: boolean;
  accounts: DemoAccount[];
}

interface DemoCreated {
  password: string;
  accounts: DemoAccount[];
}

/** Super admin: create or remove a labelled set of test data for trying the portal. */
export function DemoDataButton({ onChanged }: { onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <FlaskConicalIcon />
        Demo data
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[600px]">
          {open ? (
            <DemoDataPanel
              onChanged={onChanged}
              onClose={() => setOpen(false)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function DemoDataPanel({
  onChanged,
  onClose,
}: {
  onChanged: () => void;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<DemoStatus | null>(null);
  const [created, setCreated] = useState<DemoCreated | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    api<DemoStatus>("/portal/admin/demo-data")
      .then(setStatus)
      .catch((err) => setError(errorMessage(err)));
  }, []);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<DemoCreated>("/portal/admin/demo-data", {
        method: "POST",
      });
      setCreated(res);
      setStatus({ exists: true, accounts: res.accounts });
      onChanged();
      toast.success("Demo data created");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api("/portal/admin/demo-data", { method: "DELETE" });
      setStatus((s) => (s ? { ...s, exists: false } : s));
      setCreated(null);
      setConfirmRemove(false);
      onChanged();
      toast.success("Demo data removed");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <DialogHeader>
        <DialogTitle className="text-heading-md">Demo data</DialogTitle>
        <DialogDescription>
          Test data for trying the portal: Demo District with a district club
          and a university chapter, three portal accounts, 11 Volunteers (3
          waiting for approval), and 10 projects at every stage: draft, waiting
          for review, rejected, upcoming, live now, cancelled, finished, report
          waiting, report approved, and an older camp that gives one Volunteer
          enough points for the certificate, plus gem claims to review.
          Everything is labelled &quot;Demo&quot; and can be removed again here.
        </DialogDescription>
      </DialogHeader>
      <FormError message={error} />

      {created ? (
        <div className="space-y-3 rounded-md border bg-muted p-4">
          <p className="text-body-md-strong text-contrast">
            Sign in as any of these accounts with this password. It&apos;s shown
            only now, so copy it.
          </p>
          <div className="flex items-center gap-3">
            <code className="rounded-sm bg-card px-3 py-2 text-body-md text-contrast">
              {created.password}
            </code>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void navigator.clipboard.writeText(created.password);
                toast.success("Password copied");
              }}
            >
              <CopyIcon />
              Copy
            </Button>
          </div>
        </div>
      ) : null}

      {status ? (
        <ul className="divide-y rounded-md border">
          {status.accounts.map((a) => (
            <li key={a.email} className="px-4 py-3">
              <p className="text-body-md-strong text-contrast">{a.name}</p>
              <p className="text-body-sm">
                {a.email} · {a.role}
              </p>
            </li>
          ))}
        </ul>
      ) : null}

      {created ? (
        <div className="space-y-2 rounded-md border p-4">
          <p className="text-body-md-strong text-contrast">What to try</p>
          <ul className="list-disc space-y-1 pl-5 text-body-md">
            <li>
              Demo Chapter Leader: Projects, then Monitor the live project and
              mark someone as here. In Reports, add the report for the finished
              mangrove project.
            </li>
            <li>
              Demo District Director: review the campus audit project and the
              lagoon report, then approve or send them back.
            </li>
            <li>
              Demo University Coordinator: approve new Volunteers, continue the
              draft, and create a new project.
            </li>
            <li>
              Points and certificate: open Volunteers in the Demo District Club.
              The first Volunteer is past 500 points, so their profile has the
              certificate to download.
            </li>
            <li>
              Gems: as the Demo Chapter Leader, open Gems and review the 3
              claims waiting (one is a resubmit), then try Undo and Edit gems.
            </li>
          </ul>
        </div>
      ) : null}

      {status?.exists && !created ? (
        <p className="text-body-sm text-muted-foreground">
          Demo data already exists. The password was shown when it was created.
          To get a new one, remove the demo data and create it again.
        </p>
      ) : null}

      {confirmRemove ? (
        <p className="rounded-md bg-warning-light p-3 text-body-md text-warning">
          This deletes Demo District, its chapters, the demo accounts and the
          demo Volunteers, plus anyone else who joined the demo chapters. Remove
          it?
        </p>
      ) : null}

      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          Close
        </Button>
        {status?.exists ? (
          confirmRemove ? (
            <Button
              variant="destructive"
              onClick={() => void remove()}
              disabled={busy}
            >
              {busy ? "Removing…" : "Yes, remove demo data"}
            </Button>
          ) : (
            <Button
              variant="destructive"
              onClick={() => setConfirmRemove(true)}
              disabled={busy}
            >
              Remove demo data
            </Button>
          )
        ) : (
          <Button onClick={() => void create()} disabled={busy || !status}>
            {busy ? "Creating…" : "Create demo data"}
          </Button>
        )}
      </DialogFooter>
    </div>
  );
}
