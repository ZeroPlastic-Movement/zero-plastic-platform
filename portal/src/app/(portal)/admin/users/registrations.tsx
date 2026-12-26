"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CopyIcon,
  LinkIcon,
  MailWarningIcon,
  PlusIcon,
  SearchIcon,
} from "lucide-react";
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
import { groupClubs } from "@/lib/clubs";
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

type RegFilter = "PENDING" | "APPROVED" | "REJECTED";
/** UNVERIFIED people wait too: they registered but haven't confirmed their email. */
type RegStatus = RegFilter | "UNVERIFIED";
type ApproveAs =
  | "COORDINATOR"
  | "ADVISOR"
  | "DISTRICT_DIRECTOR"
  | "PRESIDENT"
  | "SOCIAL_MEDIA_MANAGER";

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
  verifiedAt: string | null;
  linkLabel: string;
  portalUserId: string | null;
  account?: { status: "ACTIVE" | "DISABLED"; hasPassword: boolean } | null;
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
  PRESIDENT: "President",
  SOCIAL_MEDIA_MANAGER: "Social Media Manager",
};

const AS_HINT: Record<ApproveAs, string> = {
  COORDINATOR: "Looks after one or more clubs",
  ADVISOR: "From the university, same access as a Coordinator",
  DISTRICT_DIRECTOR: "Looks after one or more districts",
  PRESIDENT: "Leads one club",
  SOCIAL_MEDIA_MANAGER: "Only publishes finished projects",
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
          lead. As soon as they register, they show under Waiting for access,
          where you choose their role: Coordinator, Advisor, District Director
          or President.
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
  onDecided,
}: {
  clubs: ClubSummary[];
  districts: District[];
  /** Someone was approved or rejected, so the accounts and the waiting number changed. */
  onDecided: () => void;
}) {
  const [status, setStatus] = useState<RegFilter>("PENDING");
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

  async function resend(r: Registration) {
    try {
      await api(`/portal/admin/users/${r.portalUserId}/resend-link`, {
        method: "POST",
      });
      toast.success(`We sent ${r.firstName} a new link to set a password`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="space-y-4">
      <p className="max-w-[640px] text-body-md text-muted-foreground">
        People who registered with a sign-up link. Choose Give access, pick
        their role and save. We email them that they are approved.
      </p>
      <Tabs
        value={status}
        onValueChange={(v) => {
          setStatus(v as RegFilter);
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
              {status === "APPROVED" ? (
                <TableHead>Approved as</TableHead>
              ) : null}
              <TableHead className="pr-6 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list === null ? (
              <TableRow>
                <TableCell
                  colSpan={status === "APPROVED" ? 6 : 5}
                  className="px-6"
                >
                  <Skeleton className="h-6 w-full" />
                </TableCell>
              </TableRow>
            ) : list.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={status === "APPROVED" ? 6 : 5}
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
                    {r.status === "UNVERIFIED" ? (
                      <Badge data-tone="dotted" className="mt-1">
                        Email not confirmed
                      </Badge>
                    ) : null}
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
                    <div className="text-body-sm text-muted-foreground">
                      {r.linkLabel}
                    </div>
                  </TableCell>
                  {status === "APPROVED" ? (
                    <TableCell>
                      {r.approvedAs ? AS_LABEL[r.approvedAs] : "—"}
                      <div className="text-body-sm text-muted-foreground">
                        {!r.account
                          ? "Account removed"
                          : r.account.status === "DISABLED"
                            ? "Account disabled"
                            : r.account.hasPassword
                              ? "Can sign in"
                              : "Hasn't set a password yet"}
                      </div>
                    </TableCell>
                  ) : null}
                  <TableCell className="pr-6 text-right">
                    {r.account?.status === "ACTIVE" &&
                    !r.account.hasPassword ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="mr-2"
                        onClick={() => void resend(r)}
                      >
                        Send link again
                      </Button>
                    ) : null}
                    <Button
                      variant={status === "PENDING" ? "default" : "ghost"}
                      size="sm"
                      onClick={() => setReviewing(r)}
                    >
                      {status === "PENDING" ? "Give access" : "View"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!reviewing} onOpenChange={(o) => !o && setReviewing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[760px]">
          {reviewing ? (
            <ReviewForm
              reg={reviewing}
              clubs={clubs}
              districts={districts}
              onDone={() => {
                setReviewing(null);
                setReloadKey((k) => k + 1);
                onDecided();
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
  onDone: () => void;
}) {
  const [as, setAs] = useState<ApproveAs | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = reg.status === "PENDING" || reg.status === "UNVERIFIED";

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matches = (text: string) => !q || text.toLowerCase().includes(q);
    if (as === "DISTRICT_DIRECTOR") {
      const items = districts
        .filter((d) => matches(d.name))
        .map((d) => ({ id: d.id, name: d.name, sub: "" }));
      return items.length ? [{ title: "", items }] : [];
    }
    const open = clubs.filter(
      (c) =>
        c.status === "ACTIVE" && (as !== "ADVISOR" || c.type === "UNIVERSITY"),
    );
    return (groupClubs(open) ?? [{ title: "", clubs: open }])
      .map((g) => ({
        title: g.title,
        items: g.clubs
          .filter((c) => matches(`${c.name} ${c.district.name}`))
          .map((c) => ({ id: c.id, name: c.name, sub: c.district.name })),
      }))
      .filter((g) => g.items.length > 0);
  }, [as, clubs, districts, search]);

  const pickedNames = picked.map(
    (id) =>
      (as === "DISTRICT_DIRECTOR" ? districts : clubs).find((x) => x.id === id)
        ?.name ?? "",
  );

  function toggle(id: string, on: boolean) {
    if (as === "PRESIDENT") return setPicked(on ? [id] : []);
    setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));
  }

  async function approve() {
    if (!as) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api<{ emailSent?: boolean }>(
        `/portal/admin/registrations/${reg.id}/approve`,
        {
          method: "POST",
          body:
            as === "SOCIAL_MEDIA_MANAGER"
              ? { as }
              : as === "DISTRICT_DIRECTOR"
                ? { as, districtIds: picked }
                : { as, clubIds: picked },
        },
      );
      if (res.emailSent === false) {
        toast.warning(
          `${reg.firstName} is approved as ${AS_LABEL[as]}, but the email couldn't be sent. Send it again from the Accounts tab.`,
        );
      } else {
        toast.success(
          `${reg.firstName} is approved as ${AS_LABEL[as]}. We've emailed them how to sign in.`,
        );
      }
      onDone();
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
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const needsPlace = as !== "SOCIAL_MEDIA_MANAGER";
  const noun = as === "DISTRICT_DIRECTOR" ? "districts" : "clubs";

  return (
    <div className="space-y-5">
      <DialogHeader>
        <DialogTitle className="text-heading-md">
          {reg.firstName} {reg.lastName}
        </DialogTitle>
        <DialogDescription>
          Registered {day(reg.createdAt)} with the link &quot;{reg.linkLabel}
          &quot;.{reg.verifiedAt ? " Email confirmed." : ""}
        </DialogDescription>
      </DialogHeader>
      {reg.status === "UNVERIFIED" ? (
        <div className="flex gap-3 rounded-md border p-4 text-body-md">
          <MailWarningIcon className="size-5 shrink-0" />
          <p>
            {reg.firstName} hasn&apos;t confirmed this email yet. You can still
            give access. Check that the email is spelled correctly, because the
            sign-in link goes there.
          </p>
        </div>
      ) : null}
      <dl className="grid grid-cols-1 gap-3 rounded-md border p-4 sm:grid-cols-3">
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
            ? `Approved as ${reg.approvedAs ? AS_LABEL[reg.approvedAs] : ""} on ${day(reg.decidedAt)}. To change their role, choose Edit access on the Accounts tab.`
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
            <Label>Role</Label>
            <RadioGroup
              value={as ?? ""}
              aria-label="Role"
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
                    {AS_HINT[value]}
                  </span>
                </label>
              ))}
            </RadioGroup>
          </div>
          {as && needsPlace ? (
            <div className="space-y-2">
              <Label>
                {as === "PRESIDENT"
                  ? "Choose the club"
                  : `Choose one or more ${noun}`}
              </Label>
              {picked.length ? (
                <p className="text-body-sm text-contrast">
                  Chosen: {pickedNames.join(", ")}
                </p>
              ) : null}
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
                {groups.length === 0 ? (
                  <p className="p-2 text-body-sm text-muted-foreground">
                    Nothing matches
                  </p>
                ) : (
                  groups.map((g) => (
                    <div
                      key={g.title}
                      role="group"
                      aria-label={g.title || noun}
                    >
                      {g.title ? (
                        <p className="px-2 pt-2 pb-1 text-body-sm text-muted-foreground">
                          {g.title}
                        </p>
                      ) : null}
                      {g.items.map((o) => (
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
                      ))}
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : null}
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
                disabled={
                  saving || !as || (needsPlace && picked.length === 0)
                }
                onClick={() => void approve()}
              >
                {saving ? "Saving…" : "Save and approve"}
              </Button>
            </>
          )}
        </DialogFooter>
      ) : null}
    </div>
  );
}
