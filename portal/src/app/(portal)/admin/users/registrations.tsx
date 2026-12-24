"use client";

import { useEffect, useMemo, useState } from "react";
import { CopyIcon, LinkIcon, PlusIcon, SearchIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { Badge } from "@/components/ui/badge";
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
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import type { ClubSummary, District } from "@/lib/types";

// Leader self-registration: private sign-up links, and the requests they bring in.

interface SignupLink {
  id: string;
  label: string;
  createdAt: string;
  expiresAt: string;
  state: "ACTIVE" | "EXPIRED" | "TURNED_OFF";
  registrations: number;
  url?: string;
}

type RegStatus = "PENDING" | "APPROVED" | "REJECTED";
type ApproveAs = "COORDINATOR" | "ADVISOR" | "DISTRICT_DIRECTOR" | "PRESIDENT";

interface Registration {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  whatsapp: string;
  mobile: string;
  address: string;
  nicNumber: string;
  university: string | null;
  studyStatus: "UNDERGRADUATE" | "GRADUATED" | "NOT_A_STUDENT";
  workplace: string | null;
  status: RegStatus;
  approvedAs: ApproveAs | null;
  rejectReason: string | null;
  createdAt: string;
  decidedAt: string | null;
  linkLabel: string;
}

const STUDY_LABEL: Record<Registration["studyStatus"], string> = {
  UNDERGRADUATE: "Undergraduate",
  GRADUATED: "Graduated",
  NOT_A_STUDENT: "Not a university student",
};

const AS_LABEL: Record<ApproveAs, string> = {
  COORDINATOR: "Coordinator",
  ADVISOR: "Advisor",
  DISTRICT_DIRECTOR: "District Director",
  PRESIDENT: "Chapter President",
};

function day(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// ---------------- Sign-up links ----------------

export function SignupLinksPanel() {
  const [links, setLinks] = useState<SignupLink[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [made, setMade] = useState<SignupLink | null>(null);

  const load = () =>
    api<SignupLink[]>("/portal/admin/signup-links")
      .then((l) => {
        setLinks(l);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  useEffect(() => {
    void load();
  }, []);

  async function turnOff(link: SignupLink) {
    try {
      await api(`/portal/admin/signup-links/${link.id}/revoke`, {
        method: "POST",
      });
      toast.success(`"${link.label}" no longer works`);
      void load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <p className="max-w-[640px] text-body-md text-muted-foreground">
          Send a sign-up link privately (WhatsApp or email) to people who should
          lead. They fill in their details and confirm their email. You then
          approve each one as Coordinator, District Director or President.
        </p>
        <Button onClick={() => setCreating(true)}>
          <PlusIcon />
          New sign-up link
        </Button>
      </div>
      <FormError message={error} />
      <div className="overflow-hidden rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Link</TableHead>
              <TableHead>Made</TableHead>
              <TableHead>Works until</TableHead>
              <TableHead>Sign-ups</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="pr-6 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {links === null ? (
              <TableRow>
                <TableCell colSpan={6} className="px-6">
                  <Skeleton className="h-6 w-full" />
                </TableCell>
              </TableRow>
            ) : links.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="px-6 py-10 text-center text-body-md text-muted-foreground"
                >
                  No sign-up links yet
                </TableCell>
              </TableRow>
            ) : (
              links.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="pl-6 text-body-md-strong">
                    {l.label}
                  </TableCell>
                  <TableCell>{day(l.createdAt)}</TableCell>
                  <TableCell>{day(l.expiresAt)}</TableCell>
                  <TableCell>{l.registrations}</TableCell>
                  <TableCell>
                    <Badge
                      variant={l.state === "ACTIVE" ? "default" : "outline"}
                    >
                      {l.state === "ACTIVE"
                        ? "Active"
                        : l.state === "EXPIRED"
                          ? "Expired"
                          : "Turned off"}
                    </Badge>
                  </TableCell>
                  <TableCell className="pr-6 text-right">
                    {l.state === "ACTIVE" ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void turnOff(l)}
                      >
                        Turn off
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-[480px]">
          {creating ? (
            <NewLinkForm
              onMade={(l) => {
                setCreating(false);
                setMade(l);
                void load();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={!!made} onOpenChange={(o) => !o && setMade(null)}>
        <DialogContent className="sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle className="text-heading-md">
              Copy your sign-up link
            </DialogTitle>
            <DialogDescription>
              This is the only time the full link is shown. Share it privately.
              Anyone with it can register until {day(made?.expiresAt ?? null)},
              but nobody gets access until you approve them.
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            <Input readOnly value={made?.url ?? ""} aria-label="Sign-up link" />
            <Button
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(made?.url ?? "");
                toast.success("Link copied");
              }}
            >
              <CopyIcon />
              Copy
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setMade(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NewLinkForm({ onMade }: { onMade: (l: SignupLink) => void }) {
  const [label, setLabel] = useState("");
  const [days, setDays] = useState("14");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onMade(
        await api<SignupLink>("/portal/admin/signup-links", {
          method: "POST",
          body: { label, expiresInDays: Number(days) },
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <DialogHeader>
        <DialogTitle className="text-heading-md">New sign-up link</DialogTitle>
        <DialogDescription>
          Name it after who you&apos;ll send it to, so you can tell links apart.
        </DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      <div className="space-y-2">
        <Label htmlFor="link-label">Name</Label>
        <Input
          id="link-label"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="e.g. Coordinators 2027"
        />
      </div>
      <div className="space-y-2">
        <Label>Works for</Label>
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger aria-label="Works for">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="3">3 days</SelectItem>
            <SelectItem value="7">7 days</SelectItem>
            <SelectItem value="14">14 days</SelectItem>
            <SelectItem value="30">30 days</SelectItem>
            <SelectItem value="90">90 days</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <DialogFooter>
        <Button type="submit" disabled={saving || label.trim().length < 2}>
          <LinkIcon />
          {saving ? "Making…" : "Make link"}
        </Button>
      </DialogFooter>
    </form>
  );
}

// ---------------- Registrations ----------------

export function RegistrationsPanel({
  clubs,
  districts,
  onApproved,
}: {
  clubs: ClubSummary[];
  districts: District[];
  onApproved: () => void;
}) {
  const [status, setStatus] = useState<RegStatus>("PENDING");
  const [list, setList] = useState<Registration[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<Registration | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let stale = false;
    api<Registration[]>(`/portal/admin/registrations?status=${status}`)
      .then((l) => {
        if (stale) return;
        setList(l);
        setError(null);
      })
      .catch((err) => !stale && setError(errorMessage(err)));
    return () => {
      stale = true;
    };
  }, [status, reloadKey]);

  return (
    <div className="space-y-4">
      <Tabs
        value={status}
        onValueChange={(v) => {
          setStatus(v as RegStatus);
          setList(null);
        }}
      >
        <TabsList>
          <TabsTrigger value="PENDING">Waiting</TabsTrigger>
          <TabsTrigger value="APPROVED">Approved</TabsTrigger>
          <TabsTrigger value="REJECTED">Rejected</TabsTrigger>
        </TabsList>
      </Tabs>
      <FormError message={error} />
      <div className="overflow-hidden rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Name</TableHead>
              <TableHead>University</TableHead>
              <TableHead>Works at</TableHead>
              <TableHead>Registered</TableHead>
              <TableHead className="pr-6 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list === null ? (
              <TableRow>
                <TableCell colSpan={5} className="px-6">
                  <Skeleton className="h-6 w-full" />
                </TableCell>
              </TableRow>
            ) : list.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="px-6 py-10 text-center text-body-md text-muted-foreground"
                >
                  {status === "PENDING"
                    ? "Nobody is waiting for approval"
                    : "None yet"}
                </TableCell>
              </TableRow>
            ) : (
              list.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="pl-6">
                    <div className="text-body-md-strong text-contrast">
                      {r.firstName} {r.lastName}
                    </div>
                    <div className="text-body-sm text-muted-foreground">
                      {r.email}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div>{r.university || "—"}</div>
                    <div className="text-body-sm text-muted-foreground">
                      {STUDY_LABEL[r.studyStatus]}
                    </div>
                  </TableCell>
                  <TableCell>{r.workplace || "—"}</TableCell>
                  <TableCell>
                    {day(r.createdAt)}
                    {r.approvedAs ? (
                      <div className="text-body-sm text-muted-foreground">
                        {AS_LABEL[r.approvedAs]}
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className="pr-6 text-right">
                    <Button
                      variant={status === "PENDING" ? "default" : "ghost"}
                      size="sm"
                      onClick={() => setReviewing(r)}
                    >
                      {status === "PENDING" ? "Review" : "View"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!reviewing} onOpenChange={(o) => !o && setReviewing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
          {reviewing ? (
            <ReviewForm
              reg={reviewing}
              clubs={clubs}
              districts={districts}
              onDone={(approved) => {
                setReviewing(null);
                setReloadKey((k) => k + 1);
                if (approved) onApproved();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-body-sm text-muted-foreground">{label}</dt>
      <dd className="text-body-md break-words text-contrast">{value || "—"}</dd>
    </div>
  );
}

function ReviewForm({
  reg,
  clubs,
  districts,
  onDone,
}: {
  reg: Registration;
  clubs: ClubSummary[];
  districts: District[];
  onDone: (approved: boolean) => void;
}) {
  const [as, setAs] = useState<ApproveAs>("COORDINATOR");
  const [picked, setPicked] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = reg.status === "PENDING";

  const options = useMemo(() => {
    const all =
      as === "DISTRICT_DIRECTOR"
        ? districts.map((d) => ({ id: d.id, name: d.name, sub: "" }))
        : clubs
            .filter(
              (c) =>
                c.status === "ACTIVE" &&
                (as !== "ADVISOR" || c.type === "UNIVERSITY"),
            )
            .map((c) => ({ id: c.id, name: c.name, sub: c.district.name }));
    const q = search.trim().toLowerCase();
    return q
      ? all.filter((o) => `${o.name} ${o.sub}`.toLowerCase().includes(q))
      : all;
  }, [as, clubs, districts, search]);

  function toggle(id: string, on: boolean) {
    if (as === "PRESIDENT") return setPicked(on ? [id] : []);
    setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));
  }

  async function approve() {
    setSaving(true);
    setError(null);
    try {
      await api(`/portal/admin/registrations/${reg.id}/approve`, {
        method: "POST",
        body:
          as === "DISTRICT_DIRECTOR"
            ? { as, districtIds: picked }
            : { as, clubIds: picked },
      });
      toast.success(
        `${reg.firstName} approved as ${AS_LABEL[as]}. We emailed them a link to set their password.`,
      );
      onDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function reject() {
    setSaving(true);
    setError(null);
    try {
      await api(`/portal/admin/registrations/${reg.id}/reject`, {
        method: "POST",
        body: { reason },
      });
      toast.success(`${reg.firstName}'s registration was rejected`);
      onDone(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const noun = as === "DISTRICT_DIRECTOR" ? "districts" : "chapters";

  return (
    <div className="space-y-5">
      <DialogHeader>
        <DialogTitle className="text-heading-md">
          {reg.firstName} {reg.lastName}
        </DialogTitle>
        <DialogDescription>
          Registered {day(reg.createdAt)} with the link &quot;{reg.linkLabel}
          &quot;. Email confirmed.
        </DialogDescription>
      </DialogHeader>
      <dl className="grid grid-cols-1 gap-4 rounded-md border p-4 sm:grid-cols-2">
        <Detail label="Email" value={reg.email} />
        <Detail label="NIC / ID number" value={reg.nicNumber} />
        <Detail label="Mobile" value={reg.mobile} />
        <Detail label="WhatsApp" value={reg.whatsapp} />
        <Detail label="University" value={reg.university} />
        <Detail label="Study status" value={STUDY_LABEL[reg.studyStatus]} />
        <Detail label="Works at" value={reg.workplace} />
        <Detail label="Address" value={reg.address} />
      </dl>

      {!pending ? (
        <p className="text-body-md">
          {reg.status === "APPROVED"
            ? `Approved as ${reg.approvedAs ? AS_LABEL[reg.approvedAs] : ""} on ${day(reg.decidedAt)}. Change their access on the Accounts tab.`
            : `Rejected on ${day(reg.decidedAt)}${reg.rejectReason ? `: ${reg.rejectReason}` : "."}`}
        </p>
      ) : rejecting ? (
        <div className="space-y-2">
          <Label htmlFor="reject-reason">Reason (emailed to them)</Label>
          <Textarea
            id="reject-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Optional"
          />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Approve as</Label>
            <RadioGroup
              value={as}
              onValueChange={(v) => {
                setAs(v as ApproveAs);
                setPicked([]);
                setSearch("");
              }}
            >
              {(Object.keys(AS_LABEL) as ApproveAs[]).map((value) => (
                <label
                  key={value}
                  className="flex items-center gap-3 text-body-md"
                >
                  <RadioGroupItem value={value} />
                  {AS_LABEL[value]}
                  <span className="text-body-sm text-muted-foreground">
                    {value === "COORDINATOR"
                      ? "one or more chapters"
                      : value === "ADVISOR"
                        ? "one or more university clubs"
                        : value === "DISTRICT_DIRECTOR"
                          ? "one or more districts"
                          : "one chapter"}
                  </span>
                </label>
              ))}
            </RadioGroup>
          </div>
          <div className="space-y-2">
            <Label>
              Pick {as === "PRESIDENT" ? "the chapter" : noun}
              {picked.length ? ` (${picked.length} picked)` : ""}
            </Label>
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-icon-subtle" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${noun}`}
                style={{ paddingLeft: 48 }}
                aria-label={`Search ${noun}`}
              />
            </div>
            <div className="max-h-[220px] space-y-1 overflow-y-auto rounded-md border p-2">
              {options.length === 0 ? (
                <p className="p-2 text-body-sm text-muted-foreground">
                  Nothing matches
                </p>
              ) : (
                options.map((o) => (
                  <label
                    key={o.id}
                    className="flex items-center gap-3 rounded px-2 py-1.5 text-body-md hover:bg-accent"
                  >
                    <Checkbox
                      checked={picked.includes(o.id)}
                      onCheckedChange={(c) => toggle(o.id, c === true)}
                    />
                    <span className="flex-1">{o.name}</span>
                    {o.sub ? (
                      <span className="text-body-sm text-muted-foreground">
                        {o.sub}
                      </span>
                    ) : null}
                  </label>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <FormError message={error} />

      {pending ? (
        <DialogFooter className="gap-2">
          {rejecting ? (
            <>
              <Button variant="outline" onClick={() => setRejecting(false)}>
                Back
              </Button>
              <Button
                variant="destructive"
                disabled={saving}
                onClick={() => void reject()}
              >
                Reject registration
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setRejecting(true)}>
                Reject
              </Button>
              <Button
                disabled={saving || picked.length === 0}
                onClick={() => void approve()}
              >
                {saving ? "Approving…" : `Approve as ${AS_LABEL[as]}`}
              </Button>
            </>
          )}
        </DialogFooter>
      ) : null}
    </div>
  );
}
