"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  MoreHorizontalIcon,
  PlusIcon,
  SearchIcon,
  UserCogIcon,
} from "lucide-react";
import { toast } from "sonner";
import { initials } from "@/lib/utils";
import { FormError } from "@/components/form-error";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type {
  ClubSummary,
  District,
  PortalRole,
  PortalUser,
} from "@/lib/types";
import {
  KIND_LABEL,
  kindsOf,
  SCOPE_LABEL,
  type RoleKind,
} from "./roles-editor";
import { DemoDataButton } from "./demo-data-dialog";
import { UserDialog } from "./user-dialog";
import { RegistrationsPanel, SignupLinksPanel } from "./registrations";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

type View = "accounts" | "registrations" | "links";

type StatusFilter = "ALL" | "ACTIVE" | "INVITED" | "DISABLED";

type RoleFilter = "ALL" | "SUPER_ADMIN" | "NO_ROLE" | RoleKind;

function formatDate(iso: string | null): string {
  if (!iso) return "Never";
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function PortalUsersPage() {
  const { user: me } = useAuth();
  const router = useRouter();

  const [users, setUsers] = useState<PortalUser[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [districts, setDistricts] = useState<District[]>([]);
  const [clubs, setClubs] = useState<ClubSummary[]>([]);
  const [nationalProjects, setNationalProjects] = useState<
    Array<{ id: string; title: string | null }>
  >([]);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<PortalUser | null>(null);
  const [confirming, setConfirming] = useState<PortalUser | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey((k) => k + 1);
  const [role, setRole] = useState<RoleFilter>("ALL");
  // How many people registered and wait for access. Null until known.
  const [waiting, setWaiting] = useState<number | null>(null);
  // ?tab=registrations opens the waiting list (linked from notifications).
  // The page only renders in the browser once signed in, so window is there.
  const [picked, setPicked] = useState<View | null>(() => {
    if (typeof window === "undefined") return null;
    const tab = new URLSearchParams(window.location.search).get("tab");
    return tab === "registrations" || tab === "links" || tab === "accounts"
      ? tab
      : null;
  });
  // With no tab chosen, people waiting for access come first.
  const view: View | null =
    picked ??
    (waiting === null ? null : waiting > 0 ? "registrations" : "accounts");

  // Only super admins manage portal accounts.
  useEffect(() => {
    if (me && !me.isSuperAdmin) router.replace("/dashboard/");
  }, [me, router]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!me?.isSuperAdmin) return;
    const params = new URLSearchParams();
    if (debounced) params.set("q", debounced);
    if (status !== "ALL")
      params.set("status", status === "DISABLED" ? "DISABLED" : "ACTIVE");
    // Ignore answers to searches that were replaced by a newer one.
    let stale = false;
    api<PortalUser[]>(`/portal/admin/users${params.size ? `?${params}` : ""}`)
      .then((list) => {
        if (stale) return;
        setUsers(list);
        setLoadError(null);
      })
      .catch((err) => {
        if (!stale) setLoadError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [me, debounced, status, reloadKey]);

  useEffect(() => {
    if (!me?.isSuperAdmin) return;
    api<unknown[]>("/portal/admin/registrations?status=PENDING")
      .then((l) => setWaiting(l.length))
      .catch(() => setWaiting((n) => n ?? 0));
  }, [me, reloadKey]);

  useEffect(() => {
    if (!me?.isSuperAdmin) return;
    api<District[]>("/portal/districts")
      .then(setDistricts)
      .catch(() => setDistricts([]));
    api<ClubSummary[]>("/portal/clubs")
      .then(setClubs)
      .catch(() => setClubs([]));
    api<{ items: Array<{ id: string; title: string | null }> }>(
      "/portal/projects?national=true&pageSize=100",
    )
      .then((r) => setNationalProjects(r.items))
      .catch(() => setNationalProjects([]));
  }, [me, reloadKey]);

  const placeName = useMemo(() => {
    const names = new Map<string, string>();
    districts.forEach((d) => names.set(d.id, d.name));
    clubs.forEach((c) => names.set(c.id, c.name));
    nationalProjects.forEach((p) =>
      names.set(p.id, p.title ?? "National project"),
    );
    return (role: PortalRole) =>
      role.scope === "NATIONAL"
        ? "National"
        : (names.get(role.scopeId ?? "") ?? SCOPE_LABEL[role.scope]);
  }, [districts, clubs, nationalProjects]);

  if (!me?.isSuperAdmin) return null;

  function openCreate() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEdit(user: PortalUser) {
    setEditing(user);
    setDialogOpen(true);
  }

  function onSaved(saved: PortalUser) {
    setUsers((list) => {
      if (!list) return [saved];
      return list.some((u) => u.id === saved.id)
        ? list.map((u) => (u.id === saved.id ? saved : u))
        : [saved, ...list];
    });
  }

  async function resendLink(user: PortalUser) {
    try {
      await api(`/portal/admin/users/${user.id}/resend-link`, {
        method: "POST",
      });
      toast.success(
        user.hasPassword
          ? `Password reset link sent to ${user.email}`
          : `Set-password link sent to ${user.email}`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function setUserStatus(user: PortalUser, next: "ACTIVE" | "DISABLED") {
    try {
      const saved = await api<PortalUser>(`/portal/admin/users/${user.id}`, {
        method: "PATCH",
        body: { status: next },
      });
      onSaved(saved);
      toast.success(
        next === "DISABLED"
          ? `${user.name} can no longer sign in`
          : `${user.name} can sign in again`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const filtersOn = Boolean(debounced) || status !== "ALL" || role !== "ALL";
  const shown =
    users?.filter(
      (u) =>
        (status === "ALL" ||
          (status === "DISABLED"
            ? u.status === "DISABLED"
            : u.status === "ACTIVE" &&
              u.hasPassword === (status === "ACTIVE"))) &&
        (role === "ALL" ||
          (role === "SUPER_ADMIN"
            ? u.isSuperAdmin
            : role === "NO_ROLE"
              ? !u.isSuperAdmin && u.roles.length === 0
              : u.roles.some((r) => kindsOf(r).includes(role)))),
    ) ?? null;

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-heading-lg text-contrast">Portal users</h1>
          <p className="mt-1 text-body-md text-muted-foreground">
            Everyone who can sign in to this portal, and people waiting for
            access. Volunteers sign in to the mobile app separately.
          </p>
        </div>
        <div className="flex gap-3">
          <DemoDataButton onChanged={reload} />
          <Button onClick={openCreate}>
            <PlusIcon />
            Create account
          </Button>
        </div>
      </header>

      <Tabs
        value={view ?? ""}
        onValueChange={(v) => {
          setPicked(v as View);
          window.history.replaceState(null, "", `?tab=${v}`);
        }}
      >
        <TabsList>
          <TabsTrigger value="registrations">
            Waiting for access{waiting ? ` (${waiting})` : ""}
          </TabsTrigger>
          <TabsTrigger value="accounts">Accounts</TabsTrigger>
          <TabsTrigger value="links">Sign-up links</TabsTrigger>
        </TabsList>
      </Tabs>

      {view === null ? (
        <Skeleton className="h-40 w-full" />
      ) : view === "registrations" ? (
        <RegistrationsPanel
          clubs={clubs}
          districts={districts}
          onDecided={() => {
            // Stay on this tab, also when nobody is left waiting.
            setPicked("registrations");
            reload();
          }}
        />
      ) : view === "links" ? (
        <SignupLinksPanel />
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-[260px] flex-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-icon-subtle" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or email"
                // The theme sets input padding, so the icon's room is added inline.
                style={{ paddingLeft: 48 }}
                aria-label="Search portal users"
              />
            </div>
            <div className="w-[200px]">
              <Select
                value={role}
                onValueChange={(v: RoleFilter) => setRole(v)}
              >
                <SelectTrigger aria-label="Role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All roles</SelectItem>
                  <SelectItem value="SUPER_ADMIN">Super admin</SelectItem>
                  {(Object.keys(KIND_LABEL) as RoleKind[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {KIND_LABEL[k]}
                    </SelectItem>
                  ))}
                  <SelectItem value="NO_ROLE">No role</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="w-[200px]">
              <Select
                value={status}
                onValueChange={(v: StatusFilter) => setStatus(v)}
              >
                <SelectTrigger aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All statuses</SelectItem>
                  <SelectItem value="ACTIVE">Active</SelectItem>
                  <SelectItem value="INVITED">No password yet</SelectItem>
                  <SelectItem value="DISABLED">Disabled</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <FormError message={loadError} />

          <div className="overflow-hidden rounded-md border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Name</TableHead>
                  <TableHead>Roles</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last sign-in</TableHead>
                  <TableHead className="w-[190px] pr-6">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users === null && !loadError
                  ? Array.from({ length: 3 }).map((_, i) => (
                      <TableRow key={i}>
                        <TableCell colSpan={5} className="px-6 py-4">
                          <Skeleton className="h-10 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  : null}

                {shown?.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-16 text-center">
                      <UserCogIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
                      <p className="text-heading-sm text-contrast">
                        {filtersOn ? "No matches" : "No portal users yet"}
                      </p>
                      <p className="mt-1 text-body-md text-muted-foreground">
                        {filtersOn
                          ? "Try another name, email, role or status."
                          : "Create the first account."}
                      </p>
                      {filtersOn ? (
                        <Button
                          variant="link"
                          className="mt-3"
                          onClick={() => {
                            setQuery("");
                            setStatus("ALL");
                            setRole("ALL");
                          }}
                        >
                          Clear search
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ) : null}

                {shown?.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell className="py-4 pl-6">
                      <div className="flex items-center gap-3">
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-body-md-strong text-contrast">
                          {initials(u.name)}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-body-md-strong text-contrast">
                            {u.name}
                            {u.id === me.id ? (
                              <span className="font-normal text-muted-foreground">
                                {" "}
                                (you)
                              </span>
                            ) : null}
                          </p>
                          <p className="truncate text-body-sm text-muted-foreground">
                            {u.email}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <div className="flex max-w-[320px] flex-wrap gap-1.5">
                        {u.isSuperAdmin ? (
                          <Badge data-tone="brand">Super admin</Badge>
                        ) : null}
                        {u.roles.map((r) => (
                          <Badge
                            key={r.id}
                            data-tone="outlined"
                            title={r.title ?? undefined}
                          >
                            {r.title ? `${r.title} · ` : ""}
                            {placeName(r)}
                          </Badge>
                        ))}
                        {!u.isSuperAdmin && u.roles.length === 0 ? (
                          <span className="text-body-sm text-muted-foreground">
                            No role
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      {u.status === "DISABLED" ? (
                        <Badge data-tone="muted">Disabled</Badge>
                      ) : u.hasPassword ? (
                        <Badge data-tone="navy">Active</Badge>
                      ) : (
                        <Badge data-tone="dotted">No password yet</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-body-md">
                      {formatDate(u.lastLoginAt)}
                    </TableCell>
                    <TableCell className="pr-6 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        className="mr-1"
                        onClick={() => openEdit(u)}
                      >
                        Edit access
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Actions for ${u.name}`}
                          >
                            <MoreHorizontalIcon />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {u.status === "ACTIVE" ? (
                            <DropdownMenuItem
                              onSelect={() => void resendLink(u)}
                            >
                              {u.hasPassword
                                ? "Send password reset link"
                                : "Resend set-password link"}
                            </DropdownMenuItem>
                          ) : null}
                          {u.id !== me.id ? (
                            <>
                              {u.status === "ACTIVE" ? (
                                <DropdownMenuSeparator />
                              ) : null}
                              {u.status === "ACTIVE" ? (
                                <DropdownMenuItem
                                  variant="destructive"
                                  onSelect={() => {
                                    setConfirming(u);
                                    setConfirmOpen(true);
                                  }}
                                >
                                  Disable account
                                </DropdownMenuItem>
                              ) : (
                                <DropdownMenuItem
                                  onSelect={() =>
                                    void setUserStatus(u, "ACTIVE")
                                  }
                                >
                                  Enable account
                                </DropdownMenuItem>
                              )}
                            </>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <UserDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        user={editing}
        currentUserId={me.id}
        districts={districts}
        clubs={clubs}
        nationalProjects={nationalProjects}
        onSaved={onSaved}
      />

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Disable {confirming?.name}&apos;s account?
            </AlertDialogTitle>
            <AlertDialogDescription>
              They&apos;ll be signed out right away and can&apos;t sign in until
              you enable the account again. Their roles are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (confirming) void setUserStatus(confirming, "DISABLED");
              }}
            >
              Disable account
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
