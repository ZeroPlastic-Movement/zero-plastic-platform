"use client";

import { useEffect, useState } from "react";
import { GiftIcon, PlusIcon, SearchIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { VolunteerAvatar } from "@/components/volunteer-badges";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";

// Rewards marketplace (super admin): partner benefits Volunteers get with gems. Spending gems
// lowers only the Volunteer's spendable balance; the all-time gem total and points stay.

type RewardStatus = "ACTIVE" | "PAUSED" | "ARCHIVED";
interface Reward {
  id: string;
  title: string;
  description: string;
  howToUse: string | null;
  imageUrl: string | null;
  partner: { id: string; name: string; logoUrl: string | null } | null;
  gemCost: number;
  stock: number | null;
  perVolunteer: number;
  validUntil: string | null;
  status: RewardStatus;
  given: number;
  used: number;
}
interface Redemption {
  id: string;
  code: string;
  gems: number;
  status: "ISSUED" | "USED" | "CANCELLED";
  createdAt: string;
  usedAt: string | null;
  cancelReason: string | null;
  reward: { id: string; title: string; partner: { name: string } | null };
  volunteer: { name: string; photoUrl: string | null; email: string | null; verified?: boolean };
}
interface PartnerOption {
  id: string;
  name: string;
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const NONE = "none";

export function RewardsPage() {
  const [tab, setTab] = useState<"REWARDS" | "CODES">("REWARDS");
  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Rewards"
        description="Partner benefits Volunteers get with their gems. Spending gems lowers what a Volunteer can spend, never their all-time gem total or points."
      />
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="REWARDS">Rewards</TabsTrigger>
          <TabsTrigger value="CODES">Codes given out</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "REWARDS" ? <RewardList /> : <Codes />}
    </div>
  );
}

function RewardList() {
  const [rows, setRows] = useState<Reward[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Reward | "new" | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let stale = false;
    api<Reward[]>("/portal/admin/rewards")
      .then((r) => !stale && setRows(r))
      .catch((e) => !stale && setError(errorMessage(e)));
    return () => {
      stale = true;
    };
  }, [tick]);

  async function setStatus(r: Reward, status: RewardStatus) {
    try {
      await api(`/portal/admin/rewards/${r.id}`, {
        method: "PATCH",
        body: { status },
      });
      toast.success(
        status === "ACTIVE"
          ? "Reward is live"
          : status === "PAUSED"
            ? "Reward paused"
            : "Reward removed",
      );
      setTick((t) => t + 1);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => setEditing("new")}>
          <PlusIcon /> Add reward
        </Button>
      </div>
      <FormError message={error} />
      {!rows && !error ? (
        <Skeleton className="h-32" />
      ) : rows && rows.length === 0 ? (
        <p className="rounded-xl border bg-card p-6 text-body-md text-subtle">
          No rewards yet. Add the first partner benefit Volunteers can get with
          gems.
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows?.map((r) => (
            <li key={r.id} className="space-y-3 rounded-xl border bg-card p-5">
              <div className="flex items-start gap-3">
                {r.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={r.imageUrl}
                    alt=""
                    className="size-12 rounded-md object-cover"
                  />
                ) : (
                  <span className="flex size-12 items-center justify-center rounded-md bg-muted">
                    <GiftIcon className="size-6 text-subtle" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-label-lg text-contrast">{r.title}</p>
                  <p className="text-body-sm text-subtle">
                    {r.partner?.name ?? "Zero Plastic Movement"}
                  </p>
                </div>
                <Badge data-tone={r.status === "ACTIVE" ? "brand" : "muted"}>
                  {r.status === "ACTIVE" ? "Live" : "Paused"}
                </Badge>
              </div>
              <p className="text-body-sm text-contrast">{r.description}</p>
              <div className="flex flex-wrap gap-1.5">
                <Badge data-tone="accent">{r.gemCost} gems</Badge>
                <Badge data-tone="outlined">
                  {r.stock === null
                    ? `${r.given} given`
                    : `${r.given} of ${r.stock} given`}
                </Badge>
                <Badge data-tone="outlined">{r.used} used</Badge>
                {r.perVolunteer > 1 ? (
                  <Badge data-tone="outlined">
                    up to {r.perVolunteer} each
                  </Badge>
                ) : null}
                {r.validUntil ? (
                  <Badge data-tone="outlined">until {day(r.validUntil)}</Badge>
                ) : null}
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setEditing(r)}
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setStatus(r, r.status === "ACTIVE" ? "PAUSED" : "ACTIVE")
                  }
                >
                  {r.status === "ACTIVE" ? "Pause" : "Make live"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setStatus(r, "ARCHIVED")}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <RewardDialog
          reward={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setTick((t) => t + 1);
          }}
        />
      ) : null}
    </section>
  );
}

function RewardDialog({
  reward,
  onClose,
  onSaved,
}: {
  reward: Reward | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [partners, setPartners] = useState<PartnerOption[]>([]);
  const [title, setTitle] = useState(reward?.title ?? "");
  const [description, setDescription] = useState(reward?.description ?? "");
  const [howToUse, setHowToUse] = useState(reward?.howToUse ?? "");
  const [partnerId, setPartnerId] = useState(reward?.partner?.id ?? NONE);
  const [gemCost, setGemCost] = useState(String(reward?.gemCost ?? ""));
  const [stock, setStock] = useState(
    reward?.stock === null || reward?.stock === undefined
      ? ""
      : String(reward.stock),
  );
  const [perVolunteer, setPerVolunteer] = useState(
    String(reward?.perVolunteer ?? 1),
  );
  const [validUntil, setValidUntil] = useState(
    reward?.validUntil ? reward.validUntil.slice(0, 10) : "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<PartnerOption[]>("/portal/partners?status=APPROVED")
      .then(setPartners)
      .catch(() => undefined);
  }, []);

  async function save() {
    setBusy(true);
    setError(null);
    const body = {
      title,
      description,
      howToUse: howToUse || null,
      partnerId: partnerId === NONE ? null : partnerId,
      gemCost: Number(gemCost),
      stock: stock === "" ? null : Number(stock),
      perVolunteer: Number(perVolunteer) || 1,
      // End of that day in Sri Lanka.
      validUntil: validUntil
        ? new Date(`${validUntil}T23:59:59+05:30`).toISOString()
        : null,
    };
    try {
      await api(
        reward ? `/portal/admin/rewards/${reward.id}` : "/portal/admin/rewards",
        { method: reward ? "PATCH" : "POST", body },
      );
      toast.success(reward ? "Reward saved" : "Reward added");
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="text-heading-md">
            {reward ? "Edit reward" : "Add reward"}
          </DialogTitle>
          <DialogDescription>
            Volunteers see live rewards in the app and get a code to show the
            partner.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="rw-title">Reward</Label>
            <Input
              id="rw-title"
              value={title}
              maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Free coffee"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Partner</Label>
            <Select value={partnerId} onValueChange={setPartnerId}>
              <SelectTrigger aria-label="Partner">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Zero Plastic Movement</SelectItem>
                {partners.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rw-desc">What the Volunteer gets</Label>
            <Textarea
              id="rw-desc"
              value={description}
              maxLength={2000}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rw-how">How to use it (optional)</Label>
            <Textarea
              id="rw-how"
              value={howToUse}
              maxLength={1000}
              onChange={(e) => setHowToUse(e.target.value)}
              placeholder="Show the code at the counter. Weekdays only."
            />
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="rw-cost">Gems</Label>
              <Input
                id="rw-cost"
                type="number"
                min={1}
                value={gemCost}
                onChange={(e) => setGemCost(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rw-stock">How many</Label>
              <Input
                id="rw-stock"
                type="number"
                min={0}
                value={stock}
                placeholder="No limit"
                onChange={(e) => setStock(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rw-each">Per Volunteer</Label>
              <Input
                id="rw-each"
                type="number"
                min={1}
                value={perVolunteer}
                onChange={(e) => setPerVolunteer(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rw-until">Until</Label>
              <Input
                id="rw-until"
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
              />
            </div>
          </div>
        </div>
        <FormError message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={save}
            disabled={busy || !title.trim() || !description.trim() || !gemCost}
          >
            {reward ? "Save" : "Add reward"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Codes() {
  const [code, setCode] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<{ q: string; list: Redemption[] } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [cancelling, setCancelling] = useState<Redemption | null>(null);

  useEffect(() => {
    let stale = false;
    const qs = query ? `?code=${encodeURIComponent(query)}` : "";
    api<Redemption[]>(`/portal/admin/redemptions${qs}`)
      .then((list) => !stale && setRows({ q: query, list }))
      .catch((e) => !stale && setError(errorMessage(e)));
    return () => {
      stale = true;
    };
  }, [query, tick]);

  async function use(r: Redemption) {
    try {
      await api(`/portal/admin/redemptions/${r.id}/use`, { method: "POST" });
      toast.success(`${r.code} marked as used`);
      setTick((t) => t + 1);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const list = rows?.q === query ? rows.list : null;

  return (
    <section className="space-y-3">
      <form
        className="flex max-w-[420px] gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          setQuery(code.trim());
        }}
      >
        <Input
          aria-label="Code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Check a code, e.g. AB7K-9QXP"
        />
        <Button type="submit" variant="outline">
          <SearchIcon /> Check
        </Button>
      </form>
      <FormError message={error} />
      <div className="rounded-xl border bg-card">
        {!list && !error ? (
          <div className="p-5">
            <Skeleton className="h-12" />
          </div>
        ) : list && list.length === 0 ? (
          <p className="p-5 text-body-md text-subtle">
            {query ? "No reward with that code." : "No rewards given out yet."}
          </p>
        ) : (
          <ul className="divide-y">
            {list?.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center gap-4 px-5 py-3"
              >
                <VolunteerAvatar
                  name={r.volunteer.name}
                  photoUrl={r.volunteer.photoUrl}
                  verified={r.volunteer.verified}
                />
                <div className="min-w-[200px] flex-1">
                  <p className="text-label-lg text-contrast">
                    {r.volunteer.name}
                  </p>
                  <p className="text-body-sm text-subtle">
                    {r.reward.title}
                    {r.reward.partner
                      ? ` · ${r.reward.partner.name}`
                      : ""} · {r.gems} gems · {day(r.createdAt)}
                  </p>
                  {r.cancelReason ? (
                    <p className="text-body-sm text-subtle">
                      Cancelled: {r.cancelReason}
                    </p>
                  ) : null}
                </div>
                <code className="rounded bg-muted px-2 py-1 font-mono text-label-md">
                  {r.code}
                </code>
                <Badge
                  data-tone={
                    r.status === "ISSUED"
                      ? "amber"
                      : r.status === "USED"
                        ? "brand"
                        : "muted"
                  }
                >
                  {r.status === "ISSUED"
                    ? "Not used yet"
                    : r.status === "USED"
                      ? `Used ${r.usedAt ? day(r.usedAt) : ""}`
                      : "Cancelled"}
                </Badge>
                {r.status === "ISSUED" ? (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => use(r)}>
                      Mark used
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setCancelling(r)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      {cancelling ? (
        <CancelDialog
          redemption={cancelling}
          onClose={() => setCancelling(null)}
          onDone={() => {
            setCancelling(null);
            setTick((t) => t + 1);
          }}
        />
      ) : null}
    </section>
  );
}

function CancelDialog({
  redemption,
  onClose,
  onDone,
}: {
  redemption: Redemption;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    setBusy(true);
    try {
      await api(`/portal/admin/redemptions/${redemption.id}/cancel`, {
        method: "POST",
        body: { reason },
      });
      toast.success("Cancelled, gems returned");
      onDone();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="text-heading-md">
            Cancel {redemption.code}?
          </DialogTitle>
          <DialogDescription>
            {redemption.volunteer.name} gets their {redemption.gems} gems back
            and a notification with your reason.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="rd-reason">Reason</Label>
          <Textarea
            id="rd-reason"
            value={reason}
            maxLength={300}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <FormError message={error} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Keep it
          </Button>
          <Button onClick={submit} disabled={busy || reason.trim().length < 3}>
            Cancel reward
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
