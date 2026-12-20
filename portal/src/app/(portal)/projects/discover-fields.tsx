"use client";

import { useEffect, useState } from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

// Details Volunteers filter by in the app's Discover section, and the extra RSVP question.

interface Options {
  skills: string[];
  causes: string[];
}

interface DiscoverDraft {
  causes: string[];
  skillsNeeded: string[];
  maxVolunteers: string;
  familyFriendly: boolean;
  transportProvided: boolean;
  transportNote: string;
  rsvpQuestion: string;
}

function TagPicker({
  id,
  label,
  hint,
  presets,
  value,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  presets: string[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [typed, setTyped] = useState("");
  const has = (t: string) =>
    value.some((v) => v.toLowerCase() === t.toLowerCase());
  const toggle = (t: string) =>
    onChange(
      has(t)
        ? value.filter((v) => v.toLowerCase() !== t.toLowerCase())
        : [...value, t],
    );
  const custom = value.filter(
    (v) => !presets.some((p) => p.toLowerCase() === v.toLowerCase()),
  );
  const add = () => {
    const t = typed.trim();
    if (t && !has(t)) onChange([...value, t]);
    setTyped("");
  };
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <p className="text-body-sm text-muted-foreground">{hint}</p>
      <div className="flex flex-wrap gap-2">
        {presets.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={has(t)}
            onClick={() => toggle(t)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-body-sm",
              has(t)
                ? "border-primary bg-primary text-primary-foreground"
                : "hover:bg-accent",
            )}
          >
            {t}
          </button>
        ))}
        {custom.map((t) => (
          <span
            key={t}
            className="inline-flex items-center gap-1 rounded-full border border-primary bg-primary px-3 py-1.5 text-body-sm text-primary-foreground"
          >
            {t}
            <button
              type="button"
              aria-label={`Remove ${t}`}
              onClick={() => toggle(t)}
            >
              <XIcon className="size-3.5" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex max-w-[420px] gap-2">
        <Input
          id={id}
          value={typed}
          maxLength={60}
          placeholder="Add your own"
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button
          type="button"
          onClick={add}
          disabled={!typed.trim()}
          className="inline-flex items-center gap-1 rounded-md border px-3 text-body-sm disabled:opacity-50"
        >
          <PlusIcon className="size-4" />
          Add
        </button>
      </div>
    </div>
  );
}

export function DiscoverFields({
  draft,
  set,
}: {
  draft: DiscoverDraft;
  set: (p: Partial<DiscoverDraft>) => void;
}) {
  const [options, setOptions] = useState<Options>({ skills: [], causes: [] });
  useEffect(() => {
    api<Options>("/projects/options", { auth: false })
      .then(setOptions)
      .catch(() => undefined);
  }, []);

  return (
    <section className="space-y-5 rounded-md border p-4">
      <div>
        <p className="text-body-md font-medium text-contrast">
          Help Volunteers find this project (Optional)
        </p>
        <p className="text-body-sm text-muted-foreground">
          The app&apos;s Discover section filters by these.
        </p>
      </div>
      <TagPicker
        id="project-causes"
        label="Causes"
        hint="What the project is about."
        presets={options.causes}
        value={draft.causes}
        onChange={(causes) => set({ causes })}
      />
      <TagPicker
        id="project-skills"
        label="Skills that would help"
        hint="Volunteers with these skills see the project when they filter by their skills."
        presets={options.skills}
        value={draft.skillsNeeded}
        onChange={(skillsNeeded) => set({ skillsNeeded })}
      />
      <div className="space-y-2">
        <Label htmlFor="project-max">Places for Volunteers</Label>
        <Input
          id="project-max"
          type="number"
          min={1}
          className="w-32"
          value={draft.maxVolunteers}
          onChange={(e) => set({ maxVolunteers: e.target.value })}
        />
        <p className="text-body-sm text-muted-foreground">
          RSVP closes when it&apos;s full. Leave empty for no limit.
        </p>
      </div>
      <label className="flex items-center gap-3 text-body-md">
        <Checkbox
          checked={draft.familyFriendly}
          onCheckedChange={(c) => set({ familyFriendly: c === true })}
        />
        Family-friendly: Volunteers may bring family members
      </label>
      <div className="space-y-2">
        <label className="flex items-center gap-3 text-body-md">
          <Checkbox
            checked={draft.transportProvided}
            onCheckedChange={(c) => set({ transportProvided: c === true })}
          />
          Transport provided
        </label>
        {draft.transportProvided ? (
          <Input
            aria-label="Transport details"
            placeholder="e.g. Bus from Town Hall at 6:30 am"
            maxLength={300}
            value={draft.transportNote}
            onChange={(e) => set({ transportNote: e.target.value })}
          />
        ) : null}
      </div>
      <div className="space-y-2">
        <Label htmlFor="project-question">
          Question for everyone who says they&apos;re going
        </Label>
        <Input
          id="project-question"
          maxLength={200}
          placeholder="e.g. What is your T-shirt size?"
          value={draft.rsvpQuestion}
          onChange={(e) => set({ rsvpQuestion: e.target.value })}
        />
        <p className="text-body-sm text-muted-foreground">
          The app always asks how they&apos;ll get there and asks them to agree
          to the safety guidelines. You see the answers on the Volunteers tab.
        </p>
      </div>
    </section>
  );
}
