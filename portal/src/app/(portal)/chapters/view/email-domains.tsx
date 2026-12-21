"use client";

import { useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";
import type { ClubDetails } from "@/lib/types";

/**
 * University chapters: the email domains that verify a student with a code
 * (e.g. pdn.ac.lk, which also covers eng.pdn.ac.lk). District Director and above edit them.
 */
export function EmailDomains({
  club,
  canEdit,
  onSaved,
}: {
  club: ClubDetails;
  canEdit: boolean;
  onSaved: (c: ClubDetails) => void;
}) {
  const domains = club.emailDomains ?? [];
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(domains.join(", "));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const saved = await api<ClubDetails>(`/portal/clubs/${club.id}`, {
        method: "PATCH",
        body: {
          emailDomains: text
            .split(/[\s,;]+/)
            .map((d) => d.trim())
            .filter(Boolean),
        },
      });
      onSaved(saved);
      toast.success("University email domains saved");
      setEditing(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-md border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-[640px]">
          <h2 className="text-heading-sm text-contrast">
            Student verification
          </h2>
          <p className="mt-1 text-body-sm text-muted-foreground">
            Students join straight away. Before they download their
            certificate or recommendation letters, they verify their student
            profile: a code sent to an email on these domains verifies them at
            once. Students without one send their student ID, and the
            chapter&apos;s leaders check it on the Volunteers page.
          </p>
        </div>
        {canEdit && !editing ? (
          <Button
            variant="outline"
            onClick={() => {
              setText(domains.join(", "));
              setEditing(true);
            }}
          >
            Edit domains
          </Button>
        ) : null}
      </div>
      {editing ? (
        <form onSubmit={save} className="mt-4 space-y-3" noValidate>
          <FormError message={error} />
          <div className="space-y-2">
            <Label htmlFor="email-domains">University email domains</Label>
            <Input
              id="email-domains"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="e.g. pdn.ac.lk"
            />
            <p className="text-body-sm text-muted-foreground">
              Separate several with commas. A domain also covers its
              subdomains (pdn.ac.lk covers eng.pdn.ac.lk). Leave empty to
              verify by student ID only.
            </p>
          </div>
          <div className="flex gap-3">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditing(false)}
              disabled={saving}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          {domains.length ? (
            domains.map((d) => (
              <Badge key={d} data-tone="outlined">
                @{d}
              </Badge>
            ))
          ) : (
            <p className="text-body-md text-muted-foreground">
              No university email domain yet: students verify with their
              student ID.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
