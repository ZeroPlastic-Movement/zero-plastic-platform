"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";

interface Setting {
  key: string;
  label: string;
  value: number;
  default: number;
}

/** Super admin: what a Volunteer needs before asking for a recommendation letter. */
export function AwardRules() {
  const [rows, setRows] = useState<Setting[] | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ settings: Setting[] }>("/portal/admin/settings")
      .then((r) => {
        setRows(r.settings);
        setValues(
          Object.fromEntries(r.settings.map((s) => [s.key, String(s.value)])),
        );
      })
      .catch((e) => toast.error(errorMessage(e)));
  }, []);

  if (!rows) return null;
  const changed = rows.some((s) => String(s.value) !== values[s.key]);

  async function save() {
    setBusy(true);
    try {
      const r = await api<{ settings: Setting[] }>("/portal/admin/settings", {
        method: "PUT",
        body: {
          values: Object.fromEntries(
            Object.entries(values).map(([k, v]) => [k, Number(v)]),
          ),
        },
      });
      setRows(r.settings);
      toast.success("Award rules saved");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-md border bg-card p-5">
      <div>
        <h2 className="text-heading-sm text-contrast">
          Recommendation letters
        </h2>
        <p className="text-body-sm text-muted-foreground">
          A Volunteer can ask for a letter once they have done every compulsory
          activity below and reached these numbers.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        {rows.map((s) => (
          <div key={s.key} className="space-y-2">
            <Label htmlFor={s.key}>{s.label}</Label>
            <Input
              id={s.key}
              type="number"
              min={0}
              className="w-32"
              value={values[s.key] ?? ""}
              onChange={(e) =>
                setValues((v) => ({ ...v, [s.key]: e.target.value }))
              }
            />
          </div>
        ))}
        <Button onClick={save} disabled={!changed || busy}>
          Save rules
        </Button>
      </div>
    </section>
  );
}
