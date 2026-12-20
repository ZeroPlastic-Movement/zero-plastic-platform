"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { HandshakeIcon, PlusIcon, SearchIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { ReasonDialog } from "@/components/reason-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { canManageChapters, canSeeVolunteers } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { NOTIFICATIONS_CHANGED } from "@/lib/events";
import {
  CONTRIBUTION_LABEL,
  canRegisterPartners,
  formatLkr,
  isPresidentOrAbove,
} from "@/lib/partners";
import type {
  ClubListItem,
  Partner,
  PartnerApprovals,
  PartnerFields,
} from "@/lib/types";
import { PartnerDialog } from "./partner-dialog";

type Rejecting =
  | { kind: "partner"; id: string; name: string }
  | { kind: "link"; id: string; name: string }
  | null;

const FIELD_LABEL: Record<keyof PartnerFields, string> = {
  name: "Name",
  address: "Address",
  contactName: "Contact person",
  email: "Email",
  phone: "Mobile",
  logoUrl: "Logo",
};

export function PartnersHome() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [partners, setPartners] = useState<Partner[] | null>(null);
  const [approvals, setApprovals] = useState<PartnerApprovals | null>(null);
  const [clubs, setClubs] = useState<ClubListItem[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Partner | null | "new">(null);
  const [rejecting, setRejecting] = useState<Rejecting>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);

  const allowed = user ? canSeeVolunteers(user) : false;
  const reviewer = user ? canManageChapters(user) : false;
  const tab =
    params.get("tab") === "approvals" && reviewer ? "approvals" : "all";

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    api<Partner[]>("/portal/partners")
      .then((r) => {
        setPartners(r);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
    api<ClubListItem[]>("/portal/clubs")
      .then(setClubs)
      .catch(() => setClubs([]));
  }, [allowed, tick]);

  useEffect(() => {
    if (!reviewer) return;
    api<PartnerApprovals>("/portal/partner-approvals")
      .then(setApprovals)
      .catch((err) => setError(errorMessage(err)));
  }, [reviewer, tick]);

  if (!allowed || !user) return null;

  const chapters = clubs.filter((c) =>
    isPresidentOrAbove(user, { id: c.id, districtId: c.district.id }),
  );
  const canRegister = canRegisterPartners(user) && chapters.length > 0;
  const waiting = approvals
    ? approvals.partners.length +
      approvals.edits.length +
      approvals.projectPartners.length
    : 0;
  const shown = (partners ?? []).filter((p) =>
    p.name.toLowerCase().includes(q.trim().toLowerCase()),
  );

  async function review(
    kind: "partner" | "link",
    id: string,
    approve: boolean,
    reason?: string,
  ) {
    setBusy(id);
    try {
      const base = kind === "partner" ? "partners" : "project-partners";
      await api(`/portal/${base}/${id}/${approve ? "approve" : "reject"}`, {
        method: "POST",
        ...(approve ? {} : { body: { reason } }),
      });
      toast.success(approve ? "Approved" : "Not approved. They're told why.");
      setRejecting(null);
      reload();
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  function setTab(t: string) {
    router.replace(
      t === "approvals" ? "/partners/?tab=approvals" : "/partners/",
    );
  }

  const actions = (kind: "partner" | "link", id: string, name: string) => (
    <div className="mt-4 flex justify-end gap-2 border-t pt-4">
      <Button
        variant="outline"
        disabled={busy === id}
        onClick={() => setRejecting({ kind, id, name })}
      >
        Reject
      </Button>
      <Button
        disabled={busy === id}
        onClick={() => void review(kind, id, true)}
      >
        Approve
      </Button>
    </div>
  );

  return (
    <div className="mx-auto max-w-[1000px] space-y-6">
      <PageHeader
        title="Partners"
        description="Sponsors and collaborators. Register them once; the District Director approves them before any project can add them."
        actions={
          canRegister ? (
            <Button onClick={() => setEditing("new")}>
              <PlusIcon /> Register partner
            </Button>
          ) : null
        }
      />
      <FormError message={error} />

      {reviewer ? (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="all">All partners</TabsTrigger>
            <TabsTrigger value="approvals">
              To approve{waiting ? ` (${waiting})` : ""}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      ) : null}

      {tab === "all" ? (
        !partners ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <>
            <div className="relative max-w-[360px]">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-icon-subtle" />
              <Input
                aria-label="Search partners"
                value={q}
                placeholder="Search partners"
                style={{ paddingLeft: 36 }}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            {shown.length ? (
              <ul className="space-y-3">
                {shown.map((p) => (
                  <PartnerCard key={p.id} p={p}>
                    {canRegister ? (
                      <div className="mt-3 flex justify-end">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditing(p)}
                        >
                          Edit
                        </Button>
                      </div>
                    ) : null}
                  </PartnerCard>
                ))}
              </ul>
            ) : (
              <Empty
                title={
                  partners.length ? "No partners match" : "No partners yet"
                }
                text="Register sponsors and collaborators so chapters can add them to projects."
              />
            )}
          </>
        )
      ) : !approvals ? (
        <Skeleton className="h-64 w-full" />
      ) : waiting ? (
        <div className="space-y-6">
          {approvals.partners.length ? (
            <Section title="New partners">
              {approvals.partners.map((p) => (
                <PartnerCard key={p.id} p={p}>
                  {actions("partner", p.id, p.name)}
                </PartnerCard>
              ))}
            </Section>
          ) : null}
          {approvals.edits.length ? (
            <Section title="Partner changes">
              {approvals.edits.map((p) => (
                <PartnerCard key={p.id} p={p}>
                  {actions("partner", p.id, p.name)}
                </PartnerCard>
              ))}
            </Section>
          ) : null}
          {approvals.projectPartners.length ? (
            <Section title="Partners added to projects">
              {approvals.projectPartners.map((l) => (
                <li key={l.id} className="rounded-md border bg-card p-5">
                  <p className="text-heading-sm text-contrast">{l.name}</p>
                  <p className="text-body-sm text-muted-foreground">
                    {l.project.clubName} ·{" "}
                    <Link
                      href={`/projects/view/?id=${l.project.id}`}
                      className="text-link hover:underline"
                    >
                      {l.project.title ?? "Untitled project"}
                    </Link>
                  </p>
                  <p className="mt-3 text-body-md text-contrast">
                    {l.contributionType
                      ? CONTRIBUTION_LABEL[l.contributionType]
                      : ""}
                    {l.contributionValue !== null
                      ? ` · ${formatLkr(l.contributionValue)}`
                      : ""}
                  </p>
                  <p className="text-body-md text-contrast">{l.contribution}</p>
                  {actions("link", l.id, l.name)}
                </li>
              ))}
            </Section>
          ) : null}
        </div>
      ) : (
        <Empty
          title="Nothing to approve"
          text="New partners and partner changes show here."
        />
      )}

      <PartnerDialog
        open={editing !== null}
        partner={editing === "new" ? null : editing}
        chapters={chapters}
        onOpenChange={(o) => !o && setEditing(null)}
        onDone={() => {
          setEditing(null);
          reload();
        }}
      />
      <ReasonDialog
        open={!!rejecting}
        title={`Reject ${rejecting?.name ?? ""}?`}
        text={
          rejecting?.kind === "link"
            ? "The partner won't show on this project. The chapter's leaders see your reason."
            : "The person who sent it sees your reason and can fix and resend it."
        }
        button="Reject"
        onOpenChange={(o) => !o && setRejecting(null)}
        onConfirm={(reason) =>
          rejecting
            ? review(rejecting.kind, rejecting.id, false, reason)
            : Promise.resolve()
        }
      />
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-heading-sm text-contrast">{title}</h2>
      <ul className="space-y-3">{children}</ul>
    </section>
  );
}

function PartnerCard({
  p,
  children,
}: {
  p: Partner;
  children?: React.ReactNode;
}) {
  const changes = p.pendingChanges
    ? (Object.keys(p.pendingChanges) as (keyof PartnerFields)[])
    : [];
  return (
    <li className="rounded-md border bg-card p-5">
      <div className="flex items-start gap-4">
        {p.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={p.logoUrl}
            alt=""
            className="size-12 rounded-sm border object-contain"
          />
        ) : (
          <span className="flex size-12 items-center justify-center rounded-sm border">
            <HandshakeIcon className="size-6 text-icon-subtle" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-heading-sm text-contrast">
            {p.name}
            {p.status === "PENDING" ? (
              <Badge data-tone="amber">Waiting for approval</Badge>
            ) : p.status === "REJECTED" ? (
              <Badge data-tone="muted">Not approved</Badge>
            ) : changes.length ? (
              <Badge data-tone="amber">Changes waiting</Badge>
            ) : (
              <Badge data-tone="brand">Approved</Badge>
            )}
          </p>
          <p className="mt-1 text-body-sm text-muted-foreground">
            {p.contactName} · {p.phone} · {p.email}
          </p>
          <p className="text-body-sm text-muted-foreground">
            {p.address}
            {p.districtName ? ` · ${p.districtName}` : ""}
          </p>
          {p.status === "REJECTED" && p.rejectReason ? (
            <p className="mt-2 text-body-sm text-contrast">
              Reason: {p.rejectReason}
            </p>
          ) : null}
          {changes.length ? (
            <div className="mt-3 rounded-sm bg-muted px-3 py-2 text-body-sm text-contrast">
              <p className="font-semibold">Waiting for approval:</p>
              <ul>
                {changes.map((k) => (
                  <li key={k}>
                    {FIELD_LABEL[k]}:{" "}
                    {k === "logoUrl"
                      ? p.pendingChanges?.logoUrl
                        ? "new logo"
                        : "logo removed"
                      : `${String(p[k] ?? "—")} → ${String(p.pendingChanges?.[k] ?? "—")}`}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
      {children}
    </li>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-md border bg-card px-6 py-16 text-center">
      <HandshakeIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
      <p className="text-heading-sm text-contrast">{title}</p>
      <p className="mx-auto mt-1 max-w-[420px] text-body-md text-muted-foreground">
        {text}
      </p>
    </div>
  );
}
