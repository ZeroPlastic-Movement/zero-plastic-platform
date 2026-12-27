"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Breadcrumb } from "@/components/breadcrumb";
import { FormError } from "@/components/form-error";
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
import { canManageChapters } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { ClubDetails, District } from "@/lib/types";
import {
  ChapterFields,
  chapterErrors,
  type ChapterDraft,
} from "../chapter-fields";

const EMPTY: ChapterDraft = {
  name: "",
  about: "",
  type: "",
  university: "",
  contactEmail: "",
  contactPhone: "",
};

export default function CreateChapterPage() {
  const { user } = useAuth();
  const router = useRouter();
  const allowed = user ? canManageChapters(user) : false;
  const [districts, setDistricts] = useState<District[] | null>(null);
  const [districtId, setDistrictId] = useState("");
  const [draft, setDraft] = useState<ChapterDraft>(EMPTY);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    api<District[]>("/portal/districts")
      .then((list) => {
        setDistricts(list);
        if (list.length === 1) setDistrictId(list[0].id);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [allowed]);

  if (!allowed) return null;

  const fixedDistrict = districts?.length === 1 ? districts[0] : null;
  const districtError = showErrors && !districtId ? "Choose a district" : null;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setShowErrors(true);
    if (!districtId || Object.keys(chapterErrors(draft)).length > 0) return;
    setSaving(true);
    setError(null);
    try {
      const club = await api<ClubDetails & { joined?: number }>("/portal/clubs", {
        method: "POST",
        body: {
          districtId,
          type: draft.type,
          name: draft.name.trim(),
          ...(draft.type === "UNIVERSITY"
            ? { university: draft.university.trim() }
            : {}),
          ...(draft.about.trim() ? { about: draft.about.trim() } : {}),
          ...(draft.contactEmail.trim()
            ? { contactEmail: draft.contactEmail.trim().toLowerCase() }
            : {}),
          ...(draft.contactPhone.trim()
            ? { contactPhone: draft.contactPhone.trim() }
            : {}),
        },
      });
      toast.success(
        club.joined
          ? `${club.name} created. ${club.joined} waiting ${club.joined === 1 ? "student" : "students"} joined it.`
          : `${club.name} created. Volunteers can join it in the app now.`,
      );
      router.push(`/chapters/view/?id=${club.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-[760px] space-y-6">
      <Breadcrumb
        parent="Chapters"
        href="/chapters/"
        current="Create chapter"
      />
      <header>
        <h1 className="text-heading-lg text-contrast">Create chapter</h1>
        <p className="mt-1 text-body-md text-muted-foreground">
          {fixedDistrict ? `${fixedDistrict.name} district. ` : ""}The chapter
          shows in volunteer sign up once created.
        </p>
      </header>

      <form
        onSubmit={onSubmit}
        className="space-y-6 rounded-md border bg-card p-6"
        noValidate
      >
        <FormError message={error} />
        <ChapterFields
          draft={draft}
          onChange={setDraft}
          showErrors={showErrors}
        />

        <div className="space-y-2">
          <Label htmlFor="chapter-district">District</Label>
          {fixedDistrict ? (
            <Input
              id="chapter-district"
              value={`${fixedDistrict.name} (fixed)`}
              disabled
            />
          ) : (
            <Select value={districtId} onValueChange={setDistrictId}>
              <SelectTrigger
                id="chapter-district"
                aria-invalid={Boolean(districtError)}
              >
                <SelectValue placeholder="Choose a district" />
              </SelectTrigger>
              <SelectContent>
                {(districts ?? []).map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {districtError ? (
            <p className="text-body-sm text-error">{districtError}</p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-6">
          <p className="text-body-sm text-muted-foreground">
            Leaders are added after the chapter is created, from the chapter
            page.
          </p>
          <div className="flex gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => router.push("/chapters/")}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating…" : "Create chapter"}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
