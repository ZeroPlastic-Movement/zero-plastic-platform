"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BuildingIcon, MapIcon, PencilIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { isNational } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { DistrictDetails } from "@/lib/types";
import { DistrictClubsDialog } from "./district-clubs-dialog";

export default function DistrictsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const national = user ? isNational(user) : false;
  const [districts, setDistricts] = useState<DistrictDetails[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DistrictDetails | null>(null);
  const [addingClubs, setAddingClubs] = useState<DistrictDetails | null>(null);

  useEffect(() => {
    if (user && !national) router.replace("/dashboard/");
  }, [user, national, router]);

  useEffect(() => {
    if (!national) return;
    api<DistrictDetails[]>("/portal/districts")
      .then((list) => {
        setDistricts(list);
        setLoadError(null);
      })
      .catch((err) => setLoadError(errorMessage(err)));
  }, [national]);

  if (!national) return null;

  function onSaved(saved: DistrictDetails) {
    setDistricts((list) => {
      const next = list ?? [];
      const merged = next.some((d) => d.id === saved.id)
        ? next.map((d) => (d.id === saved.id ? { ...d, ...saved } : d))
        : [...next, { ...saved, _count: { clubs: 0 } }];
      return merged.sort((a, b) => a.name.localeCompare(b.name));
    });
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Districts"
        description="Districts are set by the national team. District Directors manage the chapters in their district."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            <PlusIcon />
            Create district
          </Button>
        }
      />

      <FormError message={loadError} />

      <div className="overflow-hidden rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">District</TableHead>
              <TableHead>Chapters</TableHead>
              <TableHead className="w-[320px] pr-6">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {districts === null && !loadError
              ? Array.from({ length: 3 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={3} className="px-6 py-4">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              : null}
            {districts?.length === 0 ? (
              <TableRow>
                <TableCell colSpan={3} className="py-16 text-center">
                  <MapIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
                  <p className="text-heading-sm text-contrast">
                    No districts yet
                  </p>
                  <p className="mt-1 text-body-md text-muted-foreground">
                    Create your first district, then add its chapters.
                  </p>
                </TableCell>
              </TableRow>
            ) : null}
            {districts?.map((d) => (
              <TableRow key={d.id}>
                <TableCell className="py-4 pl-6 text-body-md-strong text-contrast">
                  {d.name}
                </TableCell>
                <TableCell>
                  <Link
                    href={`/chapters/?districtId=${d.id}`}
                    className="text-body-md text-link hover:underline"
                  >
                    {d._count?.clubs ?? 0}{" "}
                    {d._count?.clubs === 1 ? "chapter" : "chapters"}
                  </Link>
                </TableCell>
                <TableCell className="pr-6 text-right">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setAddingClubs(d)}
                  >
                    <BuildingIcon />
                    Add district clubs
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditing(d);
                      setDialogOpen(true);
                    }}
                  >
                    <PencilIcon />
                    Rename
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <DistrictClubsDialog
        district={addingClubs}
        onOpenChange={(o) => !o && setAddingClubs(null)}
        onCreated={(districtId, count) =>
          setDistricts((list) =>
            (list ?? []).map((d) =>
              d.id === districtId
                ? { ...d, _count: { clubs: (d._count?.clubs ?? 0) + count } }
                : d,
            ),
          )
        }
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DistrictForm
            district={editing}
            onDone={() => setDialogOpen(false)}
            onSaved={onSaved}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DistrictForm({
  district,
  onDone,
  onSaved,
}: {
  district: DistrictDetails | null;
  onDone: () => void;
  onSaved: (d: DistrictDetails) => void;
}) {
  const [name, setName] = useState(district?.name ?? "");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nameError = name.trim().length < 2 ? "Enter the district name" : null;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (nameError) return;
    setSaving(true);
    setError(null);
    try {
      const saved = district
        ? await api<DistrictDetails>(`/portal/districts/${district.id}`, {
            method: "PATCH",
            body: { name: name.trim() },
          })
        : await api<DistrictDetails>("/portal/districts", {
            method: "POST",
            body: { name: name.trim() },
          });
      onSaved(saved);
      toast.success(
        district ? "District renamed" : `${saved.name} district created`,
      );
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate>
      <DialogHeader>
        <DialogTitle className="text-heading-md">
          {district ? "Rename district" : "Create district"}
        </DialogTitle>
        <DialogDescription>
          {district
            ? "Volunteers and chapters see the new name right away."
            : "After creating it, add its chapters and give its District Director a portal account."}
        </DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      <div className="space-y-2">
        <Label htmlFor="district-name">District name</Label>
        <Input
          id="district-name"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Colombo"
          aria-invalid={touched && Boolean(nameError)}
        />
        {touched && nameError ? (
          <p className="text-body-sm text-error">{nameError}</p>
        ) : null}
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onDone}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : district ? "Save" : "Create district"}
        </Button>
      </DialogFooter>
    </form>
  );
}
