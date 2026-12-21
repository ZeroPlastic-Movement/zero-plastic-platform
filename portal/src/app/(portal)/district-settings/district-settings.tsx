"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LockIcon } from "lucide-react";
import { toast } from "sonner";
import { AlertSwitches } from "@/components/alert-switches";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { districtIds, isNational } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface DistrictRow {
  id: string;
  name: string;
  about: string | null;
  coverUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  updatedAt: string;
}

interface Draft {
  about: string;
  contactEmail: string;
  contactPhone: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * District Settings (District Director journey 7): district profile and district alerts.
 * The District team (who has District Director access) is managed by the super admin in
 * Portal users, because portal accounts are created only by the super admin (Nish, 19 Dec 2026).
 */
export function DistrictSettings() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const allowed = user
    ? isNational(user) || districtIds(user).length > 0
    : false;
  const [districts, setDistricts] = useState<DistrictRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(
    params.get("districtId"),
  );

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    api<DistrictRow[]>("/portal/districts")
      .then(setDistricts)
      .catch((err) => setError(errorMessage(err)));
  }, [allowed]);

  const own = user ? districtIds(user) : [];
  const district =
    districts?.find((d) => d.id === chosenId) ??
    districts?.find((d) => own.includes(d.id)) ??
    districts?.[0] ??
    null;

  return (
    <div className="mx-auto max-w-[900px] space-y-6">
      <PageHeader
        title="District Settings"
        description="Keep your district's profile and alerts up to date."
      />
      <FormError message={error} />
      {!districts ? (
        <Skeleton className="h-96 w-full" />
      ) : !district ? (
        <p className="text-body-md">No district to show.</p>
      ) : (
        <>
          {districts.length > 1 ? (
            <Select value={district.id} onValueChange={setChosenId}>
              <SelectTrigger className="w-72" aria-label="District">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {districts.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <Tabs defaultValue="profile">
            <TabsList>
              <TabsTrigger value="profile">District profile</TabsTrigger>
              <TabsTrigger value="notifications">Notifications</TabsTrigger>
            </TabsList>
            <TabsContent value="profile" className="pt-4">
              <DistrictProfileForm
                key={district.id}
                district={district}
                onSaved={(d) =>
                  setDistricts((list) =>
                    (list ?? []).map((x) =>
                      x.id === d.id ? { ...x, ...d } : x,
                    ),
                  )
                }
              />
            </TabsContent>
            <TabsContent value="notifications" className="pt-4">
              <div className="rounded-md border bg-card p-6">
                <p className="mb-4 text-body-md text-muted-foreground">
                  One switch per alert, for the whole District team. Changes
                  save right away. Each person picks in-app or email in their
                  own account settings.
                </p>
                <AlertSwitches
                  path={`/portal/districts/${district.id}/alerts`}
                />
              </div>
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}

function DistrictProfileForm({
  district,
  onSaved,
}: {
  district: DistrictRow;
  onSaved: (d: DistrictRow) => void;
}) {
  const saved = useMemo<Draft>(
    () => ({
      about: district.about ?? "",
      contactEmail: district.contactEmail ?? "",
      contactPhone: district.contactPhone ?? "",
    }),
    [district],
  );
  const [draft, setDraft] = useState<Draft>(saved);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const dirty = (Object.keys(saved) as Array<keyof Draft>).some(
    (k) => draft[k].trim() !== saved[k].trim(),
  );
  const emailError =
    draft.contactEmail.trim() && !EMAIL_RE.test(draft.contactEmail.trim())
      ? "Enter a valid email"
      : null;

  // Design (District Settings 2): leaving the page with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (emailError) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api<DistrictRow>(`/portal/districts/${district.id}`, {
        method: "PATCH",
        body: {
          about: draft.about.trim(),
          ...(draft.contactEmail.trim()
            ? { contactEmail: draft.contactEmail.trim().toLowerCase() }
            : {}),
          contactPhone: draft.contactPhone.trim(),
        },
      });
      onSaved(res);
      setTouched(false);
      toast.success("District profile saved", { duration: 4000 });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="space-y-6 rounded-md border bg-card p-6"
    >
      <FormError message={error} />
      <div className="space-y-2">
        <Label>District name</Label>
        <div className="flex items-center gap-2 rounded-md border bg-muted px-3 py-2 text-body-md text-muted-foreground">
          <LockIcon className="size-4" />
          {district.name}
        </div>
        <p className="text-body-sm text-muted-foreground">
          Set by the national team.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="d-about">About (Optional)</Label>
        <Textarea
          id="d-about"
          rows={5}
          maxLength={2000}
          value={draft.about}
          onChange={(e) => setDraft((d) => ({ ...d, about: e.target.value }))}
          placeholder="What the district team does and how chapters can reach you."
        />
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="d-email">Contact email (Optional)</Label>
          <Input
            id="d-email"
            type="email"
            value={draft.contactEmail}
            onChange={(e) =>
              setDraft((d) => ({ ...d, contactEmail: e.target.value }))
            }
            onBlur={() => setTouched(true)}
            aria-invalid={Boolean(touched && emailError)}
          />
          {touched && emailError ? (
            <p className="text-body-sm text-error">{emailError}</p>
          ) : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="d-phone">Contact phone (Optional)</Label>
          <Input
            id="d-phone"
            value={draft.contactPhone}
            onChange={(e) =>
              setDraft((d) => ({ ...d, contactPhone: e.target.value }))
            }
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
        <p className="mr-auto text-body-sm text-muted-foreground">
          Last saved{" "}
          {new Date(district.updatedAt).toLocaleString("en-GB", {
            day: "numeric",
            month: "short",
            hour: "numeric",
            minute: "2-digit",
          })}
        </p>
        {dirty ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => setDraft(saved)}
          >
            Discard changes
          </Button>
        ) : null}
        <Button
          type="submit"
          disabled={!dirty || saving || Boolean(emailError)}
        >
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
