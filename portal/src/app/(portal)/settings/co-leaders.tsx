"use client";

import { useCallback, useEffect, useState } from "react";
import { MoreHorizontalIcon, PlusIcon, UsersIcon } from "lucide-react";
import { toast } from "sonner";
import { initials } from "@/components/app-sidebar";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";

export interface ClubLeader {
  roleId: string;
  portalUserId: string;
  name: string;
  email: string;
  phone: string | null;
  title: string | null;
  isClubAdmin: boolean;
  isCoordinator: boolean;
  isAdvisor?: boolean;
  accountStatus: "ACTIVE" | "DISABLED";
}

interface LeadersResponse {
  canManage: boolean;
  leaders: ClubLeader[];
}

type Open =
  | { kind: "add" }
  | { kind: "edit"; leader: ClubLeader }
  | { kind: "remove"; leader: ClubLeader }
  | null;

/** Co-leaders tab (design: Club Settings 7 to 11). */
export function CoLeaders({ clubId }: { clubId: string }) {
  const [data, setData] = useState<LeadersResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);

  const load = useCallback(() => {
    api<LeadersResponse>(`/portal/clubs/${clubId}/leaders`)
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [clubId]);

  useEffect(load, [load]);

  if (error && !data) return <FormError message={error} />;
  if (!data) return <Skeleton className="h-64 w-full" />;

  const coLeaders = data.leaders.filter(
    (l) => !l.isClubAdmin && !l.isCoordinator && !l.isAdvisor,
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-heading-sm text-contrast">
            Club leaders · {data.leaders.length}
          </h2>
          <p className="mt-1 text-body-md text-muted-foreground">
            Co-leaders help run the club in the portal. Volunteers see them on
            their My club page.
          </p>
        </div>
        {data.canManage ? (
          <Button onClick={() => setOpen({ kind: "add" })}>
            <PlusIcon />
            Add co-leader
          </Button>
        ) : null}
      </div>

      <ul className="divide-y rounded-md border bg-card">
        {data.leaders.map((l) => (
          <li
            key={l.roleId}
            className="flex flex-wrap items-center gap-4 px-6 py-4"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-body-sm-strong text-contrast">
              {initials(l.name)}
            </span>
            <div className="min-w-[200px] flex-1">
              <p className="text-body-md-strong text-contrast">
                {l.name}
                {l.accountStatus === "DISABLED" ? (
                  <span className="ml-2 text-body-sm text-muted-foreground">
                    (account disabled)
                  </span>
                ) : null}
              </p>
              <p className="text-body-sm">
                {[l.email, l.phone].filter(Boolean).join(" · ")}
              </p>
            </div>
            <span className="text-body-md text-contrast">
              {l.title ?? "Leader"}
            </span>
            {l.isCoordinator ? (
              <Badge data-tone="brand">Coordinator</Badge>
            ) : l.isAdvisor ? (
              <Badge data-tone="brand">Advisor</Badge>
            ) : l.isClubAdmin ? (
              <Badge data-tone="navy">Club admin</Badge>
            ) : data.canManage ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Actions for ${l.name}`}
                  >
                    <MoreHorizontalIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onSelect={() => setOpen({ kind: "edit", leader: l })}
                  >
                    Edit role
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => setOpen({ kind: "remove", leader: l })}
                  >
                    Remove
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <span className="w-9" />
            )}
          </li>
        ))}
      </ul>

      {coLeaders.length === 0 ? (
        <div className="rounded-md border border-dashed px-6 py-10 text-center">
          <UsersIcon className="mx-auto mb-2 size-7 text-icon-subtle" />
          <p className="text-body-md-strong text-contrast">No co-leaders yet</p>
          <p className="mx-auto mt-1 max-w-[440px] text-body-md text-muted-foreground">
            {data.canManage
              ? "Add someone who helps run the club, such as a vice president or secretary."
              : "The club admin can add co-leaders."}
          </p>
        </div>
      ) : null}

      <Dialog
        open={open !== null && open.kind !== "remove"}
        onOpenChange={(o) => !o && setOpen(null)}
      >
        <DialogContent className="sm:max-w-[520px]">
          {open && open.kind !== "remove" ? (
            <LeaderForm
              clubId={clubId}
              leader={open.kind === "edit" ? open.leader : null}
              onClose={() => setOpen(null)}
              onSaved={(res) => {
                setData(res);
                setOpen(null);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={open?.kind === "remove"}
        onOpenChange={(o) => !o && setOpen(null)}
      >
        <DialogContent className="sm:max-w-[480px]">
          {open?.kind === "remove" ? (
            <RemoveLeader
              clubId={clubId}
              leader={open.leader}
              onClose={() => setOpen(null)}
              onRemoved={() => {
                setOpen(null);
                load();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function LeaderForm({
  clubId,
  leader,
  onClose,
  onSaved,
}: {
  clubId: string;
  leader: ClubLeader | null;
  onClose: () => void;
  onSaved: (res: LeadersResponse) => void;
}) {
  const [email, setEmail] = useState(leader?.email ?? "");
  const [title, setTitle] = useState(leader?.title ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ready = email.trim().length > 0 && title.trim().length >= 2;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      const res = leader
        ? await api<LeadersResponse>(
            `/portal/clubs/${clubId}/leaders/${leader.roleId}`,
            {
              method: "PATCH",
              body: { title: title.trim() },
            },
          )
        : await api<LeadersResponse>(`/portal/clubs/${clubId}/leaders`, {
            method: "POST",
            body: { email: email.trim().toLowerCase(), title: title.trim() },
          });
      toast.success(leader ? "Role updated" : "Co-leader added");
      onSaved(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <DialogHeader>
        <DialogTitle className="text-heading-md">
          {leader ? "Edit role" : "Add co-leader"}
        </DialogTitle>
        <DialogDescription>
          {leader
            ? `Change ${leader.name}'s role in the club.`
            : "Co-leaders sign in to the portal with their own account. The super admin creates portal accounts, so ask them first if this person doesn't have one yet."}
        </DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      <div className="space-y-2">
        <Label htmlFor="leader-email">Portal account email</Label>
        <Input
          id="leader-email"
          type="email"
          value={email}
          disabled={Boolean(leader)}
          maxLength={254}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@example.org"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="leader-title">Role</Label>
        <Input
          id="leader-title"
          value={title}
          maxLength={60}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Vice president"
        />
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={!ready || saving}>
          {saving ? "Saving…" : leader ? "Save role" : "Add co-leader"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function RemoveLeader({
  clubId,
  leader,
  onClose,
  onRemoved,
}: {
  clubId: string;
  leader: ClubLeader;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function remove() {
    setSaving(true);
    setError(null);
    try {
      await api(`/portal/clubs/${clubId}/leaders/${leader.roleId}`, {
        method: "DELETE",
      });
      toast.success(`${leader.name} is no longer a co-leader`);
      onRemoved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <DialogHeader>
        <DialogTitle className="text-heading-md">
          Remove {leader.name} as co-leader?
        </DialogTitle>
        <DialogDescription>
          They lose access to this club in the portal. They keep their portal
          account, and any Volunteer account, points and gems.
        </DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          variant="destructive"
          onClick={() => void remove()}
          disabled={saving}
        >
          {saving ? "Removing…" : "Remove"}
        </Button>
      </DialogFooter>
    </div>
  );
}
