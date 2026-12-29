"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CombineIcon, Undo2Icon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { ReasonDialog } from "@/components/reason-dialog";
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
import { Textarea } from "@/components/ui/textarea";
import {
  VolunteerAvatar,
  formatDate,
  volunteerName,
} from "@/components/volunteer-badges";
import { count, fmt } from "@/components/old-app";
import { api, errorMessage } from "@/lib/api";
import type {
  AccountAlike,
  AccountDetails,
  AccountsComparison,
  JoinableAccount,
  VolunteerAccounts,
} from "@/lib/types";
import { ActionButton } from "./profile-parts";

const SIGN_IN = { EMAIL: "Email code", GOOGLE: "Google", APPLE: "Apple" };

/**
 * One person with two accounts, e.g. one by email and one with Apple. District Directors and the
 * head office join them into one profile; the head office can undo it. Hidden for everyone else.
 */
export function JoinAccounts({
  userId,
  name,
  onChange,
}: {
  userId: string;
  name: string;
  /** Points and projects changed: the page loads again. */
  onChange: () => void;
}) {
  const [data, setData] = useState<VolunteerAccounts | null>(null);
  const [open, setOpen] = useState(false);
  const [undoing, setUndoing] = useState<string | null>(null);
  const url = `/portal/volunteers/${userId}/accounts`;

  const load = useCallback(() => {
    // The rest of the page works without it.
    api<VolunteerAccounts>(url)
      .then(setData)
      .catch(() => setData(null));
  }, [url]);
  useEffect(load, [load]);

  if (!data?.canJoin) return null;

  async function undo(reason: string) {
    try {
      await api(`${url}/${undoing}/undo`, { method: "POST", body: { reason } });
      toast.success("The two accounts are separate again");
      setUndoing(null);
      load();
      onChange();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <aside className="h-fit space-y-2 rounded-md border bg-card p-4">
      <h2 className="px-2 pb-2 text-label-section text-contrast">Accounts</h2>
      {data.joined.map((j) => (
        <div key={j.id} className="space-y-1 px-2 pb-2">
          <p className="break-words text-body-sm text-contrast">
            Joined with {j.name ?? "an account without a name"}
            {j.email ? ` (${j.email})` : ""} on {formatDate(j.joinedAt)}
            {j.joinedBy ? ` by ${j.joinedBy}` : ""}.
          </p>
          <p className="break-words text-body-sm text-muted-foreground">
            Checked: {j.note}
          </p>
          {data.canUndo ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setUndoing(j.id)}
            >
              <Undo2Icon /> Undo
            </Button>
          ) : null}
        </div>
      ))}
      {data.items.length ? (
        <p className="px-2 text-body-sm text-muted-foreground">
          {data.items.length === 1
            ? "Another account may be the same person."
            : `${data.items.length} other accounts may be the same person.`}
        </p>
      ) : null}
      <ActionButton icon={CombineIcon} onClick={() => setOpen(true)}>
        Join two accounts
      </ActionButton>
      {open ? (
        <JoinDialog
          userId={userId}
          name={name}
          suggested={data.items}
          onClose={() => setOpen(false)}
          onJoined={() => {
            setOpen(false);
            load();
            onChange();
          }}
        />
      ) : null}
      <ReasonDialog
        open={undoing !== null}
        title="Make them two accounts again?"
        text="Everything goes back to the account it came from, and each sign-in opens its own account. They sign in to the app again."
        button="Undo"
        onOpenChange={(o) => !o && setUndoing(null)}
        onConfirm={undo}
      />
    </aside>
  );
}

function JoinDialog({
  userId,
  name,
  suggested,
  onClose,
  onJoined,
}: {
  userId: string;
  name: string;
  suggested: JoinableAccount[];
  onClose: () => void;
  onJoined: () => void;
}) {
  const [otherId, setOtherId] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[860px]">
        {otherId ? (
          <Compare
            key={otherId}
            userId={userId}
            otherId={otherId}
            onBack={() => setOtherId(null)}
            onJoined={onJoined}
          />
        ) : (
          <Pick
            userId={userId}
            name={name}
            suggested={suggested}
            onPick={setOtherId}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Pick({
  userId,
  name,
  suggested,
  onPick,
}: {
  userId: string;
  name: string;
  suggested: JoinableAccount[];
  onPick: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<JoinableAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (q.trim().length < 3) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<VolunteerAccounts>(
        `/portal/volunteers/${userId}/accounts?q=${encodeURIComponent(q.trim())}`,
      );
      setFound(r.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const items = found ?? suggested;
  return (
    <>
      <DialogHeader>
        <DialogTitle>Find {name}&apos;s other account</DialogTitle>
        <DialogDescription>
          For one person who signed in twice, for example by email and with
          Apple. You compare the two accounts before anything changes.
        </DialogDescription>
      </DialogHeader>
      <form className="flex gap-2" onSubmit={(e) => void search(e)}>
        <Input
          aria-label="Search accounts"
          placeholder="Name, email or mobile number"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Button type="submit" disabled={q.trim().length < 3 || busy}>
          Search
        </Button>
      </form>
      <FormError message={error} />
      <div className="space-y-2">
        <h3 className="text-label-section text-contrast">
          {found ? "Accounts found" : "May be the same person"}
        </h3>
        {items.length ? (
          <ul className="divide-y rounded-md border">
            {items.map((a) => (
              <li key={a.userId} className="flex items-center gap-4 px-4 py-3">
                <VolunteerAvatar
                  name={a.name}
                  photoUrl={a.photoUrl}
                  size={40}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-body-md-strong text-contrast">
                      {volunteerName(a)}
                    </span>
                    <Alike why={a.why} />
                  </div>
                  <p className="break-words text-body-sm text-muted-foreground">
                    {[a.email, a.phone, a.club ?? "No club"]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <Button size="sm" onClick={() => onPick(a.userId)}>
                  Compare
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body-md text-muted-foreground">
            {found
              ? "No other account found. Try only the first name, or the email or number they signed up with."
              : "Nothing looks alike. Search by name, email or mobile number."}
          </p>
        )}
      </div>
    </>
  );
}

function Alike({ why }: { why: AccountAlike }) {
  return (
    <>
      {why.phone ? <Badge data-tone="brand">Same mobile</Badge> : null}
      {why.birthday ? <Badge data-tone="brand">Same birthday</Badge> : null}
      {why.fullName ? <Badge data-tone="brand">Same full name</Badge> : null}
    </>
  );
}

function Compare({
  userId,
  otherId,
  onBack,
  onJoined,
}: {
  userId: string;
  otherId: string;
  onBack: () => void;
  onJoined: () => void;
}) {
  const router = useRouter();
  const [data, setData] = useState<AccountsComparison | null>(null);
  const [keepId, setKeepId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    api<AccountsComparison>(`/portal/volunteers/${userId}/accounts/${otherId}`)
      .then((r) => {
        if (!current) return;
        setData(r);
        // The one with more on it, as long as it finished signing up.
        const [a, b] = r.accounts;
        const best = !a.detailsDone
          ? b
          : b.detailsDone && b.points > a.points
            ? b
            : a;
        setKeepId(best.userId);
      })
      .catch((err) => current && setError(errorMessage(err)));
    return () => {
      current = false;
    };
  }, [userId, otherId]);

  async function join() {
    setSaving(true);
    setError(null);
    try {
      const kept = await api<{
        userId: string;
        clubId: string | null;
        membershipId: string | null;
      }>(`/portal/volunteers/${userId}/join`, {
        method: "POST",
        body: { otherId, keepId, note: note.trim() },
      });
      toast.success("The two accounts are now one");
      onJoined();
      // The page may show the other account, or the club may be new.
      router.replace(
        kept.clubId
          ? `/volunteers/view/?clubId=${kept.clubId}&id=${kept.membershipId}`
          : `/volunteers/view/?user=${kept.userId}`,
      );
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  const kept = data?.accounts.find((a) => a.userId === keepId);
  return (
    <>
      <DialogHeader>
        <DialogTitle>Are these two accounts the same person?</DialogTitle>
        <DialogDescription>
          Pick the profile to keep: its name, photo, email and mobile number
          stay. Points, projects, gems and old app history of both come together
          in it, and both sign-ins open it.
        </DialogDescription>
      </DialogHeader>
      {data ? (
        <div className="space-y-5">
          <div
            role="radiogroup"
            aria-label="Profile to keep"
            className="grid gap-4 sm:grid-cols-2"
          >
            {data.accounts.map((a) => (
              <AccountCard
                key={a.userId}
                a={a}
                kept={a.userId === keepId}
                onKeep={() => setKeepId(a.userId)}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Alike why={data.alike} />
            {!data.alike.phone &&
            !data.alike.birthday &&
            !data.alike.fullName ? (
              <p className="text-body-md text-contrast">
                Nothing on these two accounts is the same. Be extra sure.
              </p>
            ) : null}
          </div>
          {data.stop ? (
            <p
              role="status"
              className="rounded-md bg-warning-light p-4 text-body-md text-warning"
            >
              {data.stop}
            </p>
          ) : (
            <>
              <p className="rounded-md bg-info-light p-4 text-body-md text-info">
                After joining: {fmt(data.pointsAfter)} points
                {kept ? ` in ${volunteerName(kept)}'s profile` : ""}.
                {data.shared.length
                  ? ` ${count(data.shared.length, "project")} on both accounts ${data.shared.length === 1 ? "counts" : "count"} once, with the higher points: ${data.shared.map((s) => s.title).join(", ")}.`
                  : ""}
              </p>
              <div className="space-y-2">
                <Label htmlFor="join-note">
                  How did you check that it is the same person?
                </Label>
                <Textarea
                  id="join-note"
                  value={note}
                  maxLength={500}
                  placeholder="e.g. I know them, and they named the projects on the other account"
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
            </>
          )}
        </div>
      ) : error ? null : (
        <Skeleton className="h-64 w-full" />
      )}
      <FormError message={error} />
      <DialogFooter>
        <Button variant="outline" onClick={onBack} disabled={saving}>
          Back
        </Button>
        {data && !data.stop ? (
          <Button
            disabled={saving || !keepId || note.trim().length < 3}
            onClick={() => void join()}
          >
            {saving ? "Joining…" : "Join the two accounts"}
          </Button>
        ) : null}
      </DialogFooter>
    </>
  );
}

function AccountCard({
  a,
  kept,
  onKeep,
}: {
  a: AccountDetails;
  kept: boolean;
  onKeep: () => void;
}) {
  const rows: [string, string][] = [
    ["Email", a.email ?? "None"],
    ["Mobile", a.phone ?? "None"],
    ["Birthday", a.birthday ? formatDate(a.birthday) : "None"],
    ["Signs in with", a.signIns.map((s) => SIGN_IN[s]).join(", ") || "Nothing"],
    ["Club", a.club ?? "None"],
    ["Signed up", formatDate(a.joinedAt)],
    ["Volunteer since", formatDate(a.volunteerSince)],
    ["Points", `${fmt(a.points)} from ${count(a.projects, "project")}`],
    ["Gems", fmt(a.gems)],
    ["Old app record", a.oldRecords ? "Linked" : "Not linked"],
    ["Certificate", a.certificate ?? "None"],
  ];
  return (
    <label
      className={`block cursor-pointer space-y-4 rounded-md border p-4 ${
        kept ? "border-primary ring-1 ring-primary" : ""
      } ${a.detailsDone ? "" : "cursor-not-allowed opacity-70"}`}
    >
      <span className="flex items-center gap-2 text-body-md-strong text-contrast">
        <input
          type="radio"
          name="keep"
          checked={kept}
          disabled={!a.detailsDone}
          onChange={onKeep}
          className="size-4 accent-primary"
        />
        {a.detailsDone ? "Keep this profile" : "Didn't finish signing up"}
      </span>
      <span className="flex items-center gap-3">
        <VolunteerAvatar name={a.name} photoUrl={a.photoUrl} size={64} />
        <span className="min-w-0 break-words text-heading-sm text-contrast">
          {volunteerName(a)}
        </span>
      </span>
      <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-body-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words text-contrast">{value}</dd>
          </div>
        ))}
      </dl>
      {a.recentProjects.length ? (
        <span className="block text-body-sm text-muted-foreground">
          Latest projects:{" "}
          {a.recentProjects
            .map((p) => `${p.title ?? "Project"} (${formatDate(p.date)})`)
            .join(", ")}
        </span>
      ) : null}
    </label>
  );
}
