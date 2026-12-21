"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import type { Catalogue, StageInfo } from "@/lib/excellence";

const ALL = "__all__";

/** A select where "All" (or "None") means no value. */
export function OptionSelect({
  value,
  onChange,
  options,
  placeholder = "All",
  allLabel = "All",
  className,
  ariaLabel,
  allowEmpty = true,
}: {
  value: string | null | undefined;
  onChange: (v: string | null) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  allLabel?: string;
  className?: string;
  ariaLabel?: string;
  allowEmpty?: boolean;
}) {
  return (
    <Select value={value || (allowEmpty ? ALL : undefined)} onValueChange={(v) => onChange(v === ALL ? null : v)}>
      <SelectTrigger className={className ?? "w-full"} aria-label={ariaLabel}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allowEmpty ? <SelectItem value={ALL}>{allLabel}</SelectItem> : null}
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function StageBadge({ stage }: { stage: StageInfo }) {
  const tone =
    stage.key === "PUBLISHED"
      ? "bg-success-light text-success"
      : stage.key === "CLARIFICATION_REQUESTED" || stage.key === "PENDING_MODERATION"
        ? "bg-warning-light text-contrast"
        : stage.key === "NOT_STARTED"
          ? "bg-muted text-muted-foreground"
          : "bg-secondary text-secondary-foreground";
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge variant="outline" className={`border-0 ${tone}`}>
        {stage.label}
      </Badge>
      {stage.underInvestigation ? (
        <Badge variant="outline" className="border-destructive/40 text-destructive">
          Under investigation
        </Badge>
      ) : null}
      {stage.followUpRequired ? (
        <Badge variant="outline" className="border-warning/50">
          Follow-up overdue
        </Badge>
      ) : null}
    </span>
  );
}

let catalogueCache: Promise<Catalogue> | null = null;

/** The question catalogue and the current framework (cached for the session). */
export function useCatalogue(): { catalogue: Catalogue | null; error: string | null } {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!catalogueCache) catalogueCache = api<Catalogue>("/portal/excellence/catalogue");
    catalogueCache.then(setCatalogue).catch((e) => {
      catalogueCache = null;
      setError(e instanceof Error ? e.message : "Couldn’t load the evaluation framework");
    });
  }, []);
  return { catalogue, error };
}

export function resetCatalogue() {
  catalogueCache = null;
}

export function EmptyState({ icon, title, text, children }: { icon?: React.ReactNode; title: string; text?: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-md border bg-card px-6 py-14 text-center">
      {icon ? <div className="mx-auto mb-3 flex justify-center text-icon-subtle">{icon}</div> : null}
      <p className="text-heading-sm text-contrast">{title}</p>
      {text ? <p className="mx-auto mt-1 max-w-xl text-body-md text-muted-foreground">{text}</p> : null}
      {children ? <div className="mt-4 flex justify-center gap-2">{children}</div> : null}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-1">
      <p className="text-body-sm text-muted-foreground">{label}</p>
      <div className="text-body-md text-contrast">{children}</div>
      {hint ? <p className="text-body-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
