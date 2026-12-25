"use client";

import { Fragment, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  DownloadIcon,
  LockIcon,
  SearchIcon,
  ShieldCheckIcon,
  ShieldAlertIcon,
} from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { api, downloadFile, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

// The permanent audit log: who did what, when, and what changed. Super admin only.
// Nothing here can be edited or deleted, by anyone.

interface Entry {
  id: string;
  createdAt: string;
  actorType: "PORTAL" | "VOLUNTEER" | "PUBLIC" | "SYSTEM";
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRoles: string | null;
  action: string;
  label: string;
  method: string;
  url: string;
  statusCode: number;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  clubId: string | null;
  clubName: string | null;
  changes: Record<string, { from: unknown; to: unknown }> | null;
  details: unknown;
  ip: string | null;
  hash: string;
}

interface Filters {
  actions: Array<{ action: string; label: string; count: number }>;
  actors: Array<{
    actorId: string;
    name: string | null;
    email: string | null;
    count: number;
  }>;
}

const ALL = "ALL";

const TYPE_NAMES: Record<string, string> = {
  project: "Project",
  club: "Chapter",
  district: "District",
  portalUser: "Portal account",
  volunteer: "Volunteer",
  membership: "Volunteer",
  leaderRole: "Chapter leader",
  committeeRole: "Committee role",
  position: "Exco / board",
  bonusPoints: "Manual points",
  oldAppEntry: "Old app marks",
  oldAppProject: "Old app project",
  oldAppRequest: "Old app request",
  partner: "Partner",
  projectPartner: "Project partner",
  gemClaim: "Gem claim",
  gemActivity: "Gem table",
  letter: "Letter",
  monthAward: "Volunteer of the month",
  message: "Message",
  reward: "Reward",
  redemption: "Reward code",
  signupLink: "Signup link",
  registration: "Registration",
  founderMessage: "Founder inbox",
  feedback: "Feedback",
  report: "Report",
  attendance: "Attendance",
};

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** "pointsAwarded" -> "Points awarded" */
function fieldName(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "string") {
    return /^\d{4}-\d{2}-\d{2}T/.test(v) ? when(v) : v;
  }
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return JSON.stringify(v);
}

function queryString(f: {
  q: string;
  actorId: string;
  action: string;
  from: string;
  to: string;
  targetId: string;
}): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.actorId !== ALL) p.set("actorId", f.actorId);
  if (f.action !== ALL) p.set("action", f.action);
  if (f.from) p.set("from", new Date(`${f.from}T00:00:00`).toISOString());
  if (f.to) p.set("to", new Date(`${f.to}T23:59:59.999`).toISOString());
  if (f.targetId) p.set("targetId", f.targetId);
  return p;
}

export default function AuditLogPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [filters, setFilters] = useState<Filters | null>(null);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [actorId, setActorId] = useState(ALL);
  const [action, setAction] = useState(ALL);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [targetId, setTargetId] = useState("");
  // Results are kept with the filters they belong to, so changing a filter shows the loader.
  const [result, setResult] = useState<{
    qs: string;
    items: Entry[];
    nextBefore: string | null;
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<{
    ok: boolean;
    checked: number;
    brokenAt: string | null;
  } | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (user && !user.isSuperAdmin) router.replace("/dashboard/");
  }, [user, router]);

  // Another page can link here with ?targetId=… to show one record's history.
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("targetId");
    if (t) void Promise.resolve().then(() => setTargetId(t));
  }, []);

  useEffect(() => {
    if (!user?.isSuperAdmin) return;
    api<Filters>("/portal/admin/audit/filters")
      .then(setFilters)
      .catch(() => setFilters({ actions: [], actors: [] }));
  }, [user]);

  const params = queryString({ q, actorId, action, from, to, targetId });
  const qs = params.toString();
  const items = result?.qs === qs ? result.items : null;
  const nextBefore = result?.qs === qs ? result.nextBefore : null;

  useEffect(() => {
    if (!user?.isSuperAdmin) return;
    let stale = false;
    api<{ items: Entry[]; nextBefore: string | null }>(
      `/portal/admin/audit?${qs}${qs ? "&" : ""}limit=50`,
    )
      .then((r) => {
        if (stale) return;
        setResult({ qs, items: r.items, nextBefore: r.nextBefore });
        setError(null);
      })
      .catch((err) => !stale && setError(errorMessage(err)));
    return () => {
      stale = true;
    };
  }, [user, qs]);

  async function loadMore() {
    if (!nextBefore) return;
    setLoadingMore(true);
    try {
      const r = await api<{ items: Entry[]; nextBefore: string | null }>(
        `/portal/admin/audit?${qs}${qs ? "&" : ""}limit=50&before=${nextBefore}`,
      );
      setResult((prev) => ({
        qs,
        items: [...(prev?.qs === qs ? prev.items : []), ...r.items],
        nextBefore: r.nextBefore,
      }));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  }

  async function runCheck() {
    setChecking(true);
    try {
      setCheck(
        await api<{ ok: boolean; checked: number; brokenAt: string | null }>(
          "/portal/admin/audit/verify",
        ),
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setChecking(false);
    }
  }

  async function download() {
    try {
      await downloadFile(`/portal/admin/audit/export?${qs}`, "audit-log.csv");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const filtersOn =
    q !== "" ||
    actorId !== ALL ||
    action !== ALL ||
    from !== "" ||
    to !== "" ||
    targetId !== "";

  function clearFilters() {
    setSearch("");
    setQ("");
    setActorId(ALL);
    setAction(ALL);
    setFrom("");
    setTo("");
    setTargetId("");
  }

  if (!user?.isSuperAdmin) return null;

  return (
    <div className="mx-auto max-w-[1280px] space-y-6">
      <PageHeader
        title="Audit log"
        description={
          <span className="inline-flex items-center gap-2">
            <LockIcon className="size-4" />
            Every approval, points change and admin action, with who did it and
            when. Kept forever: nobody can edit or delete it, you included.
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => void runCheck()}
              disabled={checking}
            >
              <ShieldCheckIcon />
              {checking ? "Checking…" : "Check nothing was changed"}
            </Button>
            <Button variant="outline" onClick={() => void download()}>
              <DownloadIcon />
              Download CSV
            </Button>
          </div>
        }
      />

      {check ? (
        <div
          className={
            check.ok
              ? "flex items-center gap-2 rounded-md border border-green-600/30 bg-green-600/10 px-4 py-3 text-body-md"
              : "flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-body-md"
          }
        >
          {check.ok ? (
            <ShieldCheckIcon className="size-4 shrink-0" />
          ) : (
            <ShieldAlertIcon className="size-4 shrink-0" />
          )}
          {check.ok
            ? `All ${check.checked.toLocaleString()} entries checked. None has been changed or removed.`
            : `Entry #${check.brokenAt} does not match its seal: the record was changed outside the app after that point. ${check.checked.toLocaleString()} entries before it are intact.`}
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <form
          className="min-w-[240px] flex-1 space-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(search);
          }}
        >
          <Label htmlFor="audit-search">Search</Label>
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="audit-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onBlur={() => setQ(search)}
              placeholder="Name, email, Volunteer, project or chapter"
              style={{ paddingLeft: "2.25rem" }}
            />
          </div>
        </form>
        <div className="w-[220px] space-y-1">
          <Label>Who</Label>
          <Select value={actorId} onValueChange={setActorId}>
            <SelectTrigger aria-label="Who">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Everyone</SelectItem>
              {filters?.actors.map((a) => (
                <SelectItem key={a.actorId} value={a.actorId}>
                  {a.name ?? a.email ?? a.actorId}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-[260px] space-y-1">
          <Label>What</Label>
          <Select value={action} onValueChange={setAction}>
            <SelectTrigger aria-label="What">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All actions</SelectItem>
              {filters?.actions.map((a) => (
                <SelectItem key={a.action} value={a.action}>
                  {a.label} ({a.count})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-from">From</Label>
          <Input
            id="audit-from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="audit-to">To</Label>
          <Input
            id="audit-to"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        {filtersOn ? (
          <Button variant="ghost" onClick={clearFilters}>
            Clear filters
          </Button>
        ) : null}
      </div>

      {targetId ? (
        <p className="text-body-sm text-muted-foreground">
          Showing the history of one record.
        </p>
      ) : null}

      <FormError message={error} />

      <div className="overflow-hidden rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8 pl-4" />
              <TableHead>When</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>What</TableHead>
              <TableHead className="pr-6">About</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items === null && !error
              ? Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={5} className="px-6 py-3">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              : null}
            {items?.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-14 text-center">
                  <p className="text-heading-sm text-contrast">
                    Nothing recorded here
                  </p>
                  <p className="mt-1 text-body-md text-muted-foreground">
                    {filtersOn
                      ? "Try another search, or clear the filters."
                      : "Actions show here as soon as anyone makes a change."}
                  </p>
                </TableCell>
              </TableRow>
            ) : null}
            {items?.map((e) => {
              const isOpen = open === e.id;
              return (
                <Fragment key={e.id}>
                  <TableRow
                    className="cursor-pointer"
                    onClick={() => setOpen(isOpen ? null : e.id)}
                  >
                    <TableCell className="pl-4 align-top">
                      {isOpen ? (
                        <ChevronDownIcon className="size-4" />
                      ) : (
                        <ChevronRightIcon className="size-4" />
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap align-top text-body-sm">
                      {when(e.createdAt)}
                    </TableCell>
                    <TableCell className="whitespace-normal align-top">
                      <div className="text-body-md-strong">
                        {e.actorName ??
                          e.actorEmail ??
                          (e.actorType === "PUBLIC"
                            ? "Not signed in"
                            : "System")}
                      </div>
                      <div className="text-body-sm text-muted-foreground">
                        {e.actorRoles ??
                          (e.actorType === "PUBLIC" ? e.actorEmail : null)}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-normal align-top">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-body-md">{e.label}</span>
                        {e.statusCode >= 400 ? (
                          <Badge variant="destructive">Refused</Badge>
                        ) : null}
                        {e.actorType === "VOLUNTEER" ? (
                          <Badge variant="secondary">Volunteer app</Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="min-w-[220px] whitespace-normal pr-6 align-top">
                      <div className="text-body-md">
                        {e.targetLabel ?? "—"}
                        {e.targetType ? (
                          <span className="text-muted-foreground">
                            {" "}
                            · {TYPE_NAMES[e.targetType] ?? e.targetType}
                          </span>
                        ) : null}
                      </div>
                      {e.clubName ? (
                        <div className="text-body-sm text-muted-foreground">
                          {e.clubName}
                        </div>
                      ) : null}
                    </TableCell>
                  </TableRow>
                  {isOpen ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell />
                      <TableCell
                        colSpan={4}
                        className="whitespace-normal pb-6 pr-6"
                      >
                        <EntryDetails entry={e} onHistory={setTargetId} />
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {nextBefore ? (
        <div className="flex justify-center">
          <Button
            variant="outline"
            onClick={() => void loadMore()}
            disabled={loadingMore}
          >
            {loadingMore ? "Loading…" : "Show older"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function EntryDetails({
  entry: e,
  onHistory,
}: {
  entry: Entry;
  onHistory: (targetId: string) => void;
}) {
  const changes = e.changes ? Object.entries(e.changes) : [];
  const created =
    changes.length > 0 && changes.every(([, c]) => c.from === null);
  return (
    <div className="space-y-4 rounded-md border bg-muted/30 p-4">
      {changes.length ? (
        <div className="space-y-2">
          <h3 className="text-body-md-strong">
            {created ? "Recorded as" : "What changed"}
          </h3>
          <table className="w-full text-body-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="w-1/4 py-1 pr-4 font-normal">Field</th>
                {created ? null : (
                  <th className="py-1 pr-4 font-normal">Before</th>
                )}
                <th className="py-1 font-normal">
                  {created ? "Value" : "After"}
                </th>
              </tr>
            </thead>
            <tbody>
              {changes.map(([k, c]) => (
                <tr key={k} className="border-t align-top">
                  <td className="py-1 pr-4">{fieldName(k)}</td>
                  {created ? null : (
                    <td className="break-all py-1 pr-4 text-muted-foreground line-through decoration-muted-foreground/50">
                      {show(c.from)}
                    </td>
                  )}
                  <td className="break-all py-1">{show(c.to)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {e.details &&
      typeof e.details === "object" &&
      Object.keys(e.details).length ? (
        <div className="space-y-2">
          <h3 className="text-body-md-strong">What they sent</h3>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-background p-3 text-body-sm">
            {JSON.stringify(e.details, null, 2)}
          </pre>
        </div>
      ) : null}
      <dl className="grid gap-x-6 gap-y-1 text-body-sm text-muted-foreground sm:grid-cols-[max-content_1fr]">
        <dt>Entry</dt>
        <dd>#{e.id}</dd>
        {e.actorEmail ? (
          <>
            <dt>Email</dt>
            <dd>{e.actorEmail}</dd>
          </>
        ) : null}
        <dt>Request</dt>
        <dd className="break-all">
          {e.method} {e.url} ({e.statusCode})
        </dd>
        {e.ip ? (
          <>
            <dt>IP address</dt>
            <dd>{e.ip}</dd>
          </>
        ) : null}
        <dt>Seal</dt>
        <dd className="break-all font-mono text-xs">{e.hash}</dd>
      </dl>
      {e.targetId ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => onHistory(e.targetId!)}
        >
          Full history of this{" "}
          {TYPE_NAMES[e.targetType ?? ""]?.toLowerCase() ?? "record"}
        </Button>
      ) : null}
    </div>
  );
}
