"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/api";
import type { AlertSettings, AlertSwitch } from "@/lib/types";
import { cn } from "@/lib/utils";

/** On/off switches for a chapter's or district's alerts, grouped as in the design. */
export function AlertSwitches({
  path,
  compact = false,
}: {
  path: string;
  compact?: boolean;
}) {
  const [settings, setSettings] = useState<AlertSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    api<AlertSettings>(path)
      .then((s) => {
        if (!stale) setSettings(s);
      })
      .catch((err) => {
        if (!stale) setError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [path]);

  async function toggle(a: AlertSwitch, on: boolean) {
    setBusy(a.type);
    try {
      setSettings(
        await api<AlertSettings>(path, {
          method: "PUT",
          body: { type: a.type, on },
        }),
      );
      toast.success(on ? `${a.label}: on` : `${a.label}: off`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (error) return <FormError message={error} />;
  if (!settings) return <Skeleton className="h-40 w-full" />;

  const groups = [...new Set(settings.alerts.map((a) => a.group))];
  return (
    <div className={cn(compact ? "space-y-4" : "space-y-6")}>
      {!settings.canEdit ? (
        <p className="text-body-sm text-muted-foreground">
          Only the chapter&apos;s leaders can change these.
        </p>
      ) : null}
      {groups.map((g) => (
        <section key={g}>
          {!compact || groups.length > 1 ? (
            <p className="mb-2 text-label-section text-muted-foreground">{g}</p>
          ) : null}
          <ul className={cn(!compact && "divide-y rounded-md border bg-card")}>
            {settings.alerts
              .filter((a) => a.group === g)
              .map((a) => (
                <li
                  key={a.type}
                  className={cn(
                    "flex items-start justify-between gap-4",
                    compact ? "py-2" : "px-5 py-4",
                  )}
                >
                  <label htmlFor={`alert-${a.type}`} className="min-w-0">
                    <span className="block text-body-md-strong text-contrast">
                      {a.label}
                    </span>
                    <span className="block text-body-sm text-muted-foreground">
                      {a.hint}
                    </span>
                  </label>
                  <Switch
                    id={`alert-${a.type}`}
                    checked={a.on}
                    disabled={!settings.canEdit || a.locked || busy === a.type}
                    onCheckedChange={(on) => void toggle(a, on)}
                    aria-label={a.label}
                  />
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
