"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PencilIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { GemTableActivity } from "@/lib/types";
import { AwardRules } from "./award-rules";

// Super admin: the gem table. What good deeds earn gems, how many, and which are compulsory
// before a Volunteer is eligible for awards.

type Editing = GemTableActivity | "new" | null;

export default function GemTablePage() {
  const { user } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState<GemTableActivity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRemoved, setShowRemoved] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (user && !user.isSuperAdmin) router.replace("/dashboard/");
  }, [user, router]);

  useEffect(() => {
    if (!user?.isSuperAdmin) return;
    let stale = false;
    api<{ activities: GemTableActivity[] }>(
      `/portal/admin/gem-activities${showRemoved ? "?archived=true" : ""}`,
    )
      .then((r) => {
        if (stale) return;
        setRows(r.activities);
        setError(null);
      })
      .catch((err) => !stale && setError(errorMessage(err)));
    return () => {
      stale = true;
    };
  }, [user, showRemoved, tick]);

  const reload = () => setTick((t) => t + 1);

  async function patch(a: GemTableActivity, body: object, done: string) {
    try {
      await api(`/portal/admin/gem-activities/${a.id}`, {
        method: "PATCH",
        body,
      });
      toast.success(done);
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function archive(a: GemTableActivity, archived: boolean) {
    try {
      await api(`/portal/admin/gem-activities/${a.id}/archive`, {
        method: "POST",
        body: { archived },
      });
      toast.success(archived ? `${a.name} removed` : `${a.name} is back`);
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (!user?.isSuperAdmin) return null;

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Gem table and award rules"
        description="Gems are for good deeds Volunteers do on their own, outside approved projects. Changes apply to gems given from now on. A compulsory activity must be done before a Volunteer can be Volunteer of the month or get a recommendation letter."
        actions={
          <Button onClick={() => setEditing("new")}>
            <PlusIcon /> Add activity
          </Button>
        }
      />

      <AwardRules />

      <label className="flex items-center gap-2 text-body-md">
        <Switch checked={showRemoved} onCheckedChange={setShowRemoved} />
        Show removed activities
      </label>

      {error ? <FormError message={error} /> : null}
      {!rows ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Activity</TableHead>
                <TableHead>How it&apos;s earned</TableHead>
                <TableHead className="text-right">Gems</TableHead>
                <TableHead>Compulsory</TableHead>
                <TableHead className="w-[1%]" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((a) => (
                <TableRow
                  key={a.id}
                  className={a.archived ? "opacity-60" : undefined}
                >
                  <TableCell className="max-w-[420px]">
                    <p className="text-body-md-strong text-contrast">
                      {a.name}
                      {a.archived ? " (removed)" : ""}
                    </p>
                    {a.description ? (
                      <p className="text-body-sm text-muted-foreground">
                        {a.description}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {a.kind === "AUTO" ? (
                      <Badge data-tone="navy">Automatic</Badge>
                    ) : (
                      <Badge data-tone="outlined">Claimed, leader checks</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right text-number-md">
                    {a.gems}
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={a.compulsory}
                      disabled={a.archived}
                      aria-label={`${a.name} is compulsory`}
                      onCheckedChange={(v) =>
                        patch(
                          a,
                          { compulsory: v },
                          v
                            ? `${a.name} is now compulsory`
                            : `${a.name} is no longer compulsory`,
                        )
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-2">
                      {!a.archived ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setEditing(a)}
                        >
                          <PencilIcon /> Edit
                        </Button>
                      ) : null}
                      {a.removable ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => archive(a, !a.archived)}
                        >
                          {a.archived ? "Restore" : "Remove"}
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-[480px]">
          {editing ? (
            <ActivityForm
              key={editing === "new" ? "new" : editing.id}
              activity={editing === "new" ? null : editing}
              onDone={() => {
                setEditing(null);
                reload();
              }}
              onCancel={() => setEditing(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ActivityForm({
  activity,
  onDone,
  onCancel,
}: {
  activity: GemTableActivity | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(activity?.name ?? "");
  const [description, setDescription] = useState(activity?.description ?? "");
  const [gems, setGems] = useState(String(activity?.gems ?? ""));
  const [compulsory, setCompulsory] = useState(activity?.compulsory ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = Number(gems);
  const ready =
    name.trim().length > 0 &&
    gems !== "" &&
    Number.isInteger(n) &&
    n >= 0 &&
    n <= 1000;

  async function save() {
    setBusy(true);
    setError(null);
    const body = { name: name.trim(), description, gems: n, compulsory };
    try {
      if (activity) {
        await api(`/portal/admin/gem-activities/${activity.id}`, {
          method: "PATCH",
          body,
        });
        toast.success(`${body.name} saved`);
      } else {
        await api("/portal/admin/gem-activities", { method: "POST", body });
        toast.success(`${body.name} added`);
      }
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <DialogHeader>
        <DialogTitle className="text-heading-md">
          {activity ? "Edit activity" : "Add activity"}
        </DialogTitle>
        <DialogDescription>
          {activity?.kind === "AUTO"
            ? "The app gives these gems automatically."
            : "Volunteers claim this in the app with photos; their chapter leader checks it and can give up to this many gems."}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <Label htmlFor="gem-name">Activity</Label>
        <Input
          id="gem-name"
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="gem-desc">What counts (Optional)</Label>
        <Textarea
          id="gem-desc"
          rows={3}
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="gem-value">Gems</Label>
        <Input
          id="gem-value"
          type="number"
          inputMode="numeric"
          min={0}
          max={1000}
          className="w-32"
          value={gems}
          onChange={(e) => setGems(e.target.value)}
        />
      </div>
      <label className="flex items-center gap-2 text-body-md">
        <Switch checked={compulsory} onCheckedChange={setCompulsory} />
        Compulsory before awards
      </label>
      {error ? <FormError message={error} /> : null}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={save} disabled={!ready || busy}>
          {activity ? "Save" : "Add activity"}
        </Button>
      </DialogFooter>
    </div>
  );
}
