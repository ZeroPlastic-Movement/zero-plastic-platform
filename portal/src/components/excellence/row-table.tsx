"use client";

import { PlusIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Row } from "@/lib/excellence";
import { OptionSelect } from "./parts";

export interface Column {
  key: string;
  label: string;
  type?: "text" | "number" | "date" | "select" | "url";
  options?: string[] | { value: string; label: string }[];
  required?: boolean;
  width?: string;
}

function opts(o: Column["options"]) {
  return (o ?? []).map((x) => (typeof x === "string" ? { value: x, label: x } : x));
}

/** Editable table of repeatable rows (team, stakeholders, media, finance...). */
export function RowTable({
  columns,
  rows,
  onChange,
  readOnly,
  addLabel = "Add row",
  empty = "Nothing added yet.",
}: {
  columns: Column[];
  rows: Row[];
  onChange: (rows: Row[]) => void;
  readOnly?: boolean;
  addLabel?: string;
  empty?: string;
}) {
  function update(i: number, key: string, value: unknown) {
    onChange(rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
  }
  return (
    <div className="space-y-2">
      {rows.length ? (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full min-w-[640px] text-body-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                {columns.map((c) => (
                  <th key={c.key} className="px-2 py-2 font-semibold text-contrast" style={{ width: c.width }}>
                    {c.label}
                    {c.required ? <span className="text-destructive"> *</span> : null}
                  </th>
                ))}
                {readOnly ? null : <th className="w-10" />}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={(r.id as string) ?? i} className="border-t align-top">
                  {columns.map((c) => {
                    const v = r[c.key];
                    if (readOnly)
                      return (
                        <td key={c.key} className="px-2 py-2">
                          {v === null || v === undefined || v === "" ? "–" : String(c.type === "date" ? String(v).slice(0, 10) : v)}
                        </td>
                      );
                    return (
                      <td key={c.key} className="px-1 py-1">
                        {c.type === "select" ? (
                          <OptionSelect
                            ariaLabel={c.label}
                            allLabel="—"
                            value={(v as string) ?? null}
                            onChange={(x) => update(i, c.key, x)}
                            options={opts(c.options)}
                          />
                        ) : (
                          <Input
                            aria-label={c.label}
                            type={c.type === "number" ? "number" : c.type === "date" ? "date" : "text"}
                            min={c.type === "number" ? 0 : undefined}
                            step={c.type === "number" ? "any" : undefined}
                            value={v === null || v === undefined ? "" : c.type === "date" ? String(v).slice(0, 10) : String(v)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              update(i, c.key, c.type === "number" ? (raw === "" ? null : Number(raw)) : raw === "" ? null : raw);
                            }}
                          />
                        )}
                      </td>
                    );
                  })}
                  {readOnly ? null : (
                    <td className="px-1 py-1">
                      <Button type="button" variant="ghost" size="icon" aria-label="Remove row" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                        <Trash2Icon />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-body-sm text-muted-foreground">{empty}</p>
      )}
      {readOnly ? null : (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, {}])}>
          <PlusIcon /> {addLabel}
        </Button>
      )}
    </div>
  );
}

/** Drops empty rows and rows missing required fields' basic shape before saving. */
export function cleanRows(rows: Row[] | undefined, columns: Column[]): Row[] {
  return (rows ?? [])
    .filter((r) => columns.some((c) => r[c.key] !== null && r[c.key] !== undefined && r[c.key] !== ""))
    .map((r) => {
      const out: Row = {};
      if (r.id) out.id = r.id;
      for (const c of columns) {
        const v = r[c.key];
        if (v !== undefined) out[c.key] = v === "" ? null : v;
      }
      for (const k of ["evidenceIds", "userId", "partnerId", "source"]) if (r[k] !== undefined && !(k in out)) out[k] = r[k];
      return out;
    });
}
