"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { HandshakeIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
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
import { Textarea } from "@/components/ui/textarea";
import { isProjectLeader, isProjectOverseer, approverName } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  CONTRIBUTION_LABEL,
  formatLkr,
  isPresidentOrAbove,
} from "@/lib/partners";
import type {
  ContributionType,
  Partner,
  PortalProject,
  PortalUser,
  ProjectPartnerLink,
} from "@/lib/types";

export function canEditPartners(
  user: PortalUser | null,
  p: PortalProject,
): boolean {
  if (!user || p.status === "CANCELLED") return false;
  if (!p.club || !p.district)
    return isProjectLeader(user, p) || isProjectOverseer(user, p);
  return isPresidentOrAbove(user, { id: p.club.id, districtId: p.district.id });
}

function StatusBadge({ l }: { l: ProjectPartnerLink }) {
  if (l.status === "APPROVED") return null;
  return l.status === "PENDING" ? (
    <Badge data-tone="amber">Waiting for approval</Badge>
  ) : (
    <Badge data-tone="muted">Not approved</Badge>
  );
}

export function PartnersCard({
  project,
  canEdit,
  onChanged,
}: {
  project: PortalProject;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const { user } = useAuth();
  /** They approve partners themselves, so nothing waits. */
  const approves = !!user && isProjectOverseer(user, project);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ProjectPartnerLink | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const links = project.partners;

  async function remove(l: ProjectPartnerLink) {
    setBusy(l.id);
    try {
      await api(`/portal/project-partners/${l.id}`, { method: "DELETE" });
      toast.success(`${l.name} removed from the project`);
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (!links.length && !canEdit) return null;
  return (
    <section className="rounded-md border bg-card p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-heading-sm text-contrast">Partners</h2>
        {canEdit ? (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <PlusIcon /> Add partner
          </Button>
        ) : null}
      </div>
      {links.length ? (
        <ul className="mt-3 divide-y">
          {links.map((l) => (
            <li key={l.id} className="flex items-start gap-3 py-3">
              {l.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={l.logoUrl}
                  alt=""
                  className="size-10 rounded-sm border object-contain"
                />
              ) : (
                <span className="flex size-10 items-center justify-center rounded-sm border">
                  <HandshakeIcon className="size-5 text-icon-subtle" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-body-md-strong text-contrast">
                  {l.name} <StatusBadge l={l} />
                </p>
                {l.contributionType ? (
                  <p className="text-body-sm text-muted-foreground">
                    {CONTRIBUTION_LABEL[l.contributionType]}
                    {l.contributionValue !== null
                      ? ` · ${formatLkr(l.contributionValue)}`
                      : ""}
                  </p>
                ) : null}
                {l.contribution ? (
                  <p className="text-body-md text-contrast">{l.contribution}</p>
                ) : null}
                {l.status === "REJECTED" && l.rejectReason ? (
                  <p className="text-body-sm text-muted-foreground">
                    Reason: {l.rejectReason}
                  </p>
                ) : null}
              </div>
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Edit ${l.name}`}
                  disabled={busy === l.id}
                  onClick={() => setEditing(l)}
                >
                  <PencilIcon />
                </Button>
              ) : null}
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${l.name}`}
                  disabled={busy === l.id}
                  onClick={() => void remove(l)}
                >
                  <Trash2Icon />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-body-md text-muted-foreground">
          No partners yet. Add sponsors and collaborators from the approved
          partner list.{" "}
          {approves
            ? "They show in the app with the project."
            : `Each one shows in the app once the ${approverName(project)} approves it.`}
        </p>
      )}
      {canEdit ? (
        <Dialog
          open={adding || !!editing}
          onOpenChange={(o) => {
            if (o) return;
            setAdding(false);
            setEditing(null);
          }}
        >
          <DialogContent className="sm:max-w-[560px]">
            {adding || editing ? (
              <PartnerForm
                project={project}
                link={editing}
                approves={approves}
                taken={links
                  .filter((l) => l.status !== "REJECTED")
                  .map((l) => l.partnerId)}
                onCancel={() => {
                  setAdding(false);
                  setEditing(null);
                }}
                onDone={() => {
                  setAdding(false);
                  setEditing(null);
                  onChanged();
                }}
              />
            ) : null}
          </DialogContent>
        </Dialog>
      ) : null}
    </section>
  );
}

/** Adds a partner, or changes what one already on the project brings. */
function PartnerForm({
  project,
  link,
  approves,
  taken,
  onCancel,
  onDone,
}: {
  project: PortalProject;
  link: ProjectPartnerLink | null;
  approves: boolean;
  taken: (string | null)[];
  onCancel: () => void;
  onDone: () => void;
}) {
  const [partners, setPartners] = useState<Partner[] | null>(null);
  const [partnerId, setPartnerId] = useState("");
  const [type, setType] = useState<ContributionType | "">(
    link?.contributionType ?? "",
  );
  const [contribution, setContribution] = useState(link?.contribution ?? "");
  const [value, setValue] = useState(link?.contributionValue?.toString() ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (link) return;
    api<Partner[]>("/portal/partners?status=APPROVED")
      .then(setPartners)
      .catch(() => setPartners([]));
  }, [link]);

  const choices = (partners ?? []).filter((p) => !taken.includes(p.id));
  const ready = (link || partnerId) && type && contribution.trim().length >= 3;

  async function save() {
    setSaving(true);
    try {
      const brings = {
        contributionType: type,
        contribution: contribution.trim(),
        contributionValue: value ? Number(value) : null,
      };
      const saved = link
        ? await api<ProjectPartnerLink>(`/portal/project-partners/${link.id}`, {
            method: "PUT",
            body: brings,
          })
        : await api<ProjectPartnerLink>(
            `/portal/projects/${project.id}/partners`,
            { method: "POST", body: { partnerId, ...brings } },
          );
      toast.success(
        `${link ? "Partner updated." : "Partner added."}${saved.status === "PENDING" ? ` It waits for the ${approverName(project)} to approve it.` : ""}`,
      );
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {link ? `Edit ${link.name}` : "Add a partner"}
        </DialogTitle>
        <DialogDescription>
          {link ? (
            approves ? (
              "Change what this partner brings to the project."
            ) : (
              `Changes need approval from the ${approverName(project)}. Until then the partner doesn't show in the app.`
            )
          ) : (
            <>
              Only approved partners can be added. Not listed?{" "}
              <Link
                href="/partners/"
                target="_blank"
                className="text-link hover:underline"
              >
                Register or approve them first
              </Link>{" "}
              (opens in a new tab).
            </>
          )}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        {link ? null : (
          <div className="space-y-2">
            <Label>Partner</Label>
            <Select value={partnerId} onValueChange={setPartnerId}>
              <SelectTrigger aria-label="Partner">
                <SelectValue
                  placeholder={
                    partners && !choices.length
                      ? "No approved partners yet"
                      : "Pick a partner"
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {choices.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>What they bring</Label>
            <Select
              value={type}
              onValueChange={(v) => setType(v as ContributionType)}
            >
              <SelectTrigger aria-label="Contribution type">
                <SelectValue placeholder="Pick a type" />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(CONTRIBUTION_LABEL) as ContributionType[]).map(
                  (t) => (
                    <SelectItem key={t} value={t}>
                      {CONTRIBUTION_LABEL[t]}
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="partner-value">Value in LKR (Optional)</Label>
            <Input
              id="partner-value"
              inputMode="numeric"
              value={value}
              onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="partner-contribution">Contribution</Label>
          <Textarea
            id="partner-contribution"
            value={contribution}
            maxLength={500}
            placeholder="e.g. Sponsors gloves, bags and water for 40 Volunteers"
            onChange={(e) => setContribution(e.target.value)}
          />
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={!ready || saving} onClick={() => void save()}>
          {!approves
            ? "Send for approval"
            : link
              ? "Save changes"
              : "Add partner"}
        </Button>
      </DialogFooter>
    </>
  );
}
