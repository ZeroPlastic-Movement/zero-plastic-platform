"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, errorMessage } from "@/lib/api";
import type { DistrictDetails } from "@/lib/types";

// The 25 administrative districts of Sri Lanka (same list as the API).
export const SRI_LANKA_DISTRICTS = [
  "Ampara",
  "Anuradhapura",
  "Badulla",
  "Batticaloa",
  "Colombo",
  "Galle",
  "Gampaha",
  "Hambantota",
  "Jaffna",
  "Kalutara",
  "Kandy",
  "Kegalle",
  "Kilinochchi",
  "Kurunegala",
  "Mannar",
  "Matale",
  "Matara",
  "Monaragala",
  "Mullaitivu",
  "Nuwara Eliya",
  "Polonnaruwa",
  "Puttalam",
  "Ratnapura",
  "Trincomalee",
  "Vavuniya",
];

export function DistrictClubsDialog({
  district,
  onOpenChange,
  onCreated,
}: {
  district: DistrictDetails | null;
  onOpenChange: (o: boolean) => void;
  onCreated: (districtId: string, count: number) => void;
}) {
  return (
    <Dialog open={!!district} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        {district ? (
          <Form
            district={district}
            onDone={() => onOpenChange(false)}
            onCreated={onCreated}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Form({
  district,
  onDone,
  onCreated,
}: {
  district: DistrictDetails;
  onDone: () => void;
  onCreated: (districtId: string, count: number) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const toggle = (n: string, on: boolean) =>
    setPicked((p) => (on ? [...p, n] : p.filter((x) => x !== n)));

  async function save() {
    setBusy(true);
    try {
      const res = await api<{ created: string[]; skipped: string[] }>(
        `/portal/districts/${district.id}/district-clubs`,
        { method: "POST", body: { names: picked } },
      );
      const skipped = res.skipped.length
        ? ` ${res.skipped.length} already existed.`
        : "";
      toast.success(
        `${res.created.length} district club${res.created.length === 1 ? "" : "s"} added.${skipped}`,
      );
      onCreated(district.id, res.created.length);
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Add district clubs to {district.name}</DialogTitle>
        <DialogDescription>
          Each becomes &quot;[name] District Club&quot;. Volunteers who
          aren&apos;t university students (professionals, corporates, others)
          can join straight away. You or the District Director run them until
          you appoint leaders and an Exco or board.
        </DialogDescription>
      </DialogHeader>
      <div className="flex justify-end gap-3 text-body-sm">
        <button
          type="button"
          className="text-link hover:underline"
          onClick={() => setPicked(SRI_LANKA_DISTRICTS)}
        >
          Pick all
        </button>
        <button
          type="button"
          className="text-link hover:underline"
          onClick={() => setPicked([])}
        >
          Clear
        </button>
      </div>
      <div className="grid max-h-[50vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
        {SRI_LANKA_DISTRICTS.map((n) => (
          <label
            key={n}
            className="flex items-center gap-2 rounded-sm border px-3 py-2 text-body-md"
          >
            <Checkbox
              checked={picked.includes(n)}
              onCheckedChange={(v) => toggle(n, v === true)}
            />
            {n}
          </label>
        ))}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button disabled={!picked.length || busy} onClick={() => void save()}>
          Add {picked.length || ""} district club
          {picked.length === 1 ? "" : "s"}
        </Button>
      </DialogFooter>
    </>
  );
}
