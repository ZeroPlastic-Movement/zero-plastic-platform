"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import type { ClubType } from "@/lib/types";
import { cn } from "@/lib/utils";

export type ChapterType = ClubType;

export interface ChapterDraft {
  name: string;
  about: string;
  type: ChapterType | "";
  university: string;
  contactEmail: string;
  contactPhone: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function chapterErrors(
  d: ChapterDraft,
): Partial<Record<keyof ChapterDraft, string>> {
  const e: Partial<Record<keyof ChapterDraft, string>> = {};
  if (!d.name.trim()) e.name = "Enter the chapter name";
  if (!d.type) e.type = "Choose a type";
  if (d.type === "UNIVERSITY" && !d.university.trim())
    e.university = "Enter the university";
  if (d.contactEmail.trim() && !EMAIL_RE.test(d.contactEmail.trim()))
    e.contactEmail = "Enter a valid email";
  return e;
}

const TYPES: Array<{ value: ChapterType; title: string; text: string }> = [
  {
    value: "UNIVERSITY",
    title: "University",
    text: "Students join straight away and verify their student profile later.",
  },
  {
    value: "SCHOOL",
    title: "School",
    text: "For school students up to age 18. Use the school's name.",
  },
  {
    value: "DISTRICT",
    title: "District club",
    text: "Open to anyone in the district. No approval needed.",
  },
];

interface Props {
  draft: ChapterDraft;
  onChange: (d: ChapterDraft) => void;
  showErrors: boolean;
  /** Type and university are set by the District Director; chapter leaders can't change them. */
  typeLocked?: boolean;
}

export function ChapterFields({
  draft,
  onChange,
  showErrors,
  typeLocked,
}: Props) {
  const errors = showErrors ? chapterErrors(draft) : {};
  const set = (patch: Partial<ChapterDraft>) =>
    onChange({ ...draft, ...patch });

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="chapter-name">Chapter name</Label>
        <Input
          id="chapter-name"
          value={draft.name}
          maxLength={120}
          onChange={(e) => set({ name: e.target.value })}
          placeholder={
            draft.type === "SCHOOL"
              ? "e.g. Ananda College"
              : "e.g. University of Kelaniya"
          }
          aria-invalid={Boolean(errors.name)}
        />
        {errors.name ? (
          <p className="text-body-sm text-error">{errors.name}</p>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="chapter-about">Description (Optional)</Label>
        <Textarea
          id="chapter-about"
          value={draft.about}
          maxLength={2000}
          rows={3}
          onChange={(e) => set({ about: e.target.value })}
          placeholder="What does this chapter do? Shown on the My club page."
        />
      </div>

      <fieldset className="space-y-2" disabled={typeLocked}>
        <legend className="mb-2 text-body-md font-medium text-foreground">
          Type
        </legend>
        <RadioGroup
          value={draft.type}
          onValueChange={(type: ChapterType) => set({ type })}
          className="grid gap-3 sm:grid-cols-3"
          aria-invalid={Boolean(errors.type)}
        >
          {TYPES.map((t) => (
            <label
              key={t.value}
              className={cn(
                "flex cursor-pointer gap-3 rounded-md border bg-surface p-4",
                draft.type === t.value && "border-control bg-accent",
                typeLocked && "cursor-not-allowed opacity-70",
              )}
            >
              <RadioGroupItem value={t.value} className="mt-0.5" />
              <span>
                <span className="block text-body-md-strong text-contrast">
                  {t.title}
                </span>
                <span className="mt-1 block text-body-sm text-muted-foreground">
                  {t.text}
                </span>
              </span>
            </label>
          ))}
        </RadioGroup>
        {errors.type ? (
          <p className="text-body-sm text-error">{errors.type}</p>
        ) : null}
        {typeLocked ? (
          <p className="text-body-sm text-muted-foreground">
            Type is set by the District Director.
          </p>
        ) : null}
      </fieldset>

      {draft.type === "UNIVERSITY" ? (
        <div className="space-y-2">
          <Label htmlFor="chapter-university">University</Label>
          <Input
            id="chapter-university"
            value={draft.university}
            maxLength={160}
            disabled={typeLocked}
            onChange={(e) => set({ university: e.target.value })}
            placeholder="e.g. University of Kelaniya"
            aria-invalid={Boolean(errors.university)}
          />
          {errors.university ? (
            <p className="text-body-sm text-error">{errors.university}</p>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="chapter-email">Contact email (Optional)</Label>
          <Input
            id="chapter-email"
            type="email"
            value={draft.contactEmail}
            maxLength={254}
            onChange={(e) => set({ contactEmail: e.target.value })}
            aria-invalid={Boolean(errors.contactEmail)}
          />
          {errors.contactEmail ? (
            <p className="text-body-sm text-error">{errors.contactEmail}</p>
          ) : null}
        </div>
        <div className="space-y-2">
          <Label htmlFor="chapter-phone">Contact phone (Optional)</Label>
          <Input
            id="chapter-phone"
            type="tel"
            value={draft.contactPhone}
            maxLength={30}
            onChange={(e) => set({ contactPhone: e.target.value })}
          />
        </div>
      </div>
    </div>
  );
}
