"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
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
import { api, errorMessage } from "@/lib/api";
import type { ClubSummary } from "@/lib/types";

export type LeadRole = "COORDINATOR" | "ADVISOR";
export const LEAD_LABEL: Record<LeadRole, string> = {
  COORDINATOR: "Coordinator",
  ADVISOR: "Advisor",
};

interface Appointee {
  name: string;
  email: string;
  phone: string | null;
  hasAccount: boolean;
  clubName: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Super admin: find a portal account or a Volunteer, or type in someone new. */
export function AppointLeadDialog({
  club,
  role,
  onClose,
  onDone,
}: {
  club: ClubSummary;
  role: LeadRole;
  onClose: () => void;
  onDone: () => void;
}) {
  const label = LEAD_LABEL[role];
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<{ q: string; list: Appointee[] } | null>(
    null,
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const q = search.trim();
  const ready = name.trim().length >= 2 && EMAIL_RE.test(email.trim());

  useEffect(() => {
    if (q.length < 2) return;
    let stale = false;
    const timer = setTimeout(() => {
      api<Appointee[]>(`/portal/admin/appointees?q=${encodeURIComponent(q)}`)
        .then((list) => !stale && setFound({ q, list }))
        .catch((err) => !stale && setError(errorMessage(err)));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q]);

  const results = q.length >= 2 && found?.q === q ? found.list : null;

  function pick(p: Appointee) {
    setName(p.name);
    setEmail(p.email);
    setPhone(p.phone ?? "");
    setSearch("");
    setError(null);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api<{ accountCreated: boolean; name: string }>(
        `/portal/admin/clubs/${club.id}/leaders`,
        {
          method: "POST",
          body: {
            role,
            email: email.trim(),
            name: name.trim(),
            phone: phone.trim(),
          },
        },
      );
      toast.success(
        res.accountCreated
          ? `${res.name} is now ${label}. We emailed them a link to set their password.`
          : `${res.name} is now ${label}. They can sign in with their existing portal account.`,
      );
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[560px]">
        <form onSubmit={save} noValidate className="space-y-5">
          <DialogHeader>
            <DialogTitle>
              Appoint {label} of {club.name}
            </DialogTitle>
            <DialogDescription>
              {role === "ADVISOR"
                ? "The university's advisor gets the same portal access as the Coordinator, for this club only. They don't need to be a Volunteer of the club."
                : "The Coordinator gets full portal access to this club."}{" "}
              Volunteers of the club see their name, email and phone in the app.
            </DialogDescription>
          </DialogHeader>
          <FormError message={error} />
          <div className="space-y-2">
            <Label htmlFor="lead-search">Find someone (Optional)</Label>
            <Input
              id="lead-search"
              value={search}
              autoComplete="off"
              placeholder="Search portal accounts and Volunteers"
              onChange={(e) => setSearch(e.target.value)}
            />
            {results ? (
              <ul className="max-h-[200px] overflow-y-auto rounded-md border p-1">
                {results.length ? (
                  results.map((p) => (
                    <li key={p.email}>
                      <button
                        type="button"
                        onClick={() => pick(p)}
                        className="w-full rounded px-3 py-2 text-left hover:bg-accent"
                      >
                        <span className="block text-body-md-strong text-contrast">
                          {p.name || p.email}
                        </span>
                        <span className="block text-body-sm text-muted-foreground">
                          {p.email} ·{" "}
                          {p.hasAccount
                            ? "Portal account"
                            : `Volunteer${p.clubName ? `, ${p.clubName}` : ""}`}
                        </span>
                      </button>
                    </li>
                  ))
                ) : (
                  <li className="px-3 py-2 text-body-sm text-muted-foreground">
                    Nobody matches. Enter their details below.
                  </li>
                )}
              </ul>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="lead-name">Name</Label>
            <Input
              id="lead-name"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="lead-email">Email</Label>
              <Input
                id="lead-email"
                type="email"
                value={email}
                maxLength={254}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lead-phone">Phone (Optional)</Label>
              <Input
                id="lead-phone"
                value={phone}
                maxLength={30}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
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
              {saving ? "Appointing…" : `Appoint ${label}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
