"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SchoolIcon } from "lucide-react";
import { toast } from "sonner";
import { Breadcrumb } from "@/components/breadcrumb";
import { FormError } from "@/components/form-error";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/components/volunteer-badges";
import { canManageChapters } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type {
  ClubDetails,
  ClubListItem,
  District,
  SchoolSuggestion,
} from "@/lib/types";

type Action = "create" | "match" | "dismiss";

const joinedText = (n: number) =>
  `${n} ${n === 1 ? "student" : "students"} joined`;

/** Schools students typed at sign-up that have no club yet. */
export default function SchoolSuggestionsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const allowed = user ? canManageChapters(user) : false;
  const [list, setList] = useState<SchoolSuggestion[] | null>(null);
  const [schools, setSchools] = useState<ClubListItem[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{
    action: Action;
    school: SchoolSuggestion;
  } | null>(null);

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  const load = useCallback(() => {
    Promise.all([
      api<SchoolSuggestion[]>("/portal/school-suggestions"),
      api<ClubListItem[]>("/portal/clubs?type=SCHOOL&status=ACTIVE"),
      api<District[]>("/portal/districts"),
    ])
      .then(([s, c, d]) => {
        setList(s);
        setSchools(c);
        setDistricts(d);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  if (!allowed) return null;

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <Breadcrumb
        parent="Chapters"
        href="/chapters/"
        current="Suggested schools"
      />
      <header>
        <h1 className="text-heading-lg text-contrast">Suggested schools</h1>
        <p className="mt-1 text-body-md text-muted-foreground">
          Students typed these names because their school has no club yet.
          Create the club and everyone waiting joins it. A school stays here
          until you decide, even if the student leaves.
        </p>
      </header>

      <FormError message={error} />

      <div className="overflow-hidden rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">School</TableHead>
              <TableHead>District</TableHead>
              <TableHead>Students waiting</TableHead>
              <TableHead>First asked</TableHead>
              <TableHead className="pr-6 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list === null && !error ? (
              <TableRow>
                <TableCell colSpan={5} className="px-6 py-4">
                  <Skeleton className="h-8 w-full" />
                </TableCell>
              </TableRow>
            ) : null}
            {list?.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-16 text-center">
                  <SchoolIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
                  <p className="text-heading-sm text-contrast">
                    No schools waiting
                  </p>
                  <p className="mt-1 text-body-md text-muted-foreground">
                    When a student can&apos;t find their school in the app, it
                    shows here.
                  </p>
                </TableCell>
              </TableRow>
            ) : null}
            {list?.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="py-4 pl-6 text-body-md-strong whitespace-normal text-contrast">
                  {s.name}
                </TableCell>
                <TableCell className="text-body-md">
                  {s.district.name}
                </TableCell>
                <TableCell className="max-w-[260px] whitespace-normal">
                  <p className="text-body-md text-contrast">{s.studentCount}</p>
                  <p className="text-body-sm text-muted-foreground">
                    {s.studentCount === 0
                      ? "The student who asked has left or chosen another club"
                      : s.students.join(", ")}
                    {s.studentCount > s.students.length
                      ? ` and ${s.studentCount - s.students.length} more`
                      : ""}
                  </p>
                </TableCell>
                <TableCell className="text-body-md">
                  {formatDate(s.createdAt)}
                </TableCell>
                <TableCell className="pr-6">
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setOpen({ action: "dismiss", school: s })}
                    >
                      Dismiss
                    </Button>
                    {schools.length > 0 ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setOpen({ action: "match", school: s })}
                      >
                        Already has a club
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      onClick={() => setOpen({ action: "create", school: s })}
                    >
                      Create club
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          {open ? (
            <ActionForm
              key={`${open.action}-${open.school.id}`}
              {...open}
              schools={schools}
              districts={districts}
              onClose={() => setOpen(null)}
              onDone={() => {
                setOpen(null);
                load();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ActionForm({
  action,
  school,
  schools,
  districts,
  onClose,
  onDone,
}: {
  action: Action;
  school: SchoolSuggestion;
  schools: ClubListItem[];
  districts: District[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState(school.name);
  const [districtId, setDistrictId] = useState(school.district.id);
  const [clubId, setClubId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const waiting = `${school.studentCount} waiting ${school.studentCount === 1 ? "student" : "students"}`;
  // Schools in the same district first: most mix-ups are a different spelling.
  const choices = [...schools].sort(
    (a, b) =>
      Number(b.district.id === school.district.id) -
        Number(a.district.id === school.district.id) ||
      a.name.localeCompare(b.name),
  );

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (action === "create" && name.trim().length < 3)
      return setError("Enter the school's name.");
    if (action === "match" && !clubId) return setError("Choose a school club.");
    setSaving(true);
    setError(null);
    const path = `/portal/school-suggestions/${school.id}`;
    try {
      if (action === "create") {
        const club = await api<ClubDetails & { joined: number }>(
          `${path}/create-club`,
          { method: "POST", body: { name: name.trim(), districtId } },
        );
        toast.success(`${club.name} created. ${joinedText(club.joined)}.`);
      } else if (action === "match") {
        const r = await api<{ club: { name: string }; joined: number }>(
          `${path}/use-club`,
          { method: "POST", body: { clubId } },
        );
        toast.success(`${joinedText(r.joined)} ${r.club.name}.`);
      } else {
        await api(`${path}/dismiss`, { method: "POST" });
        toast.success(`${school.name} dismissed`);
      }
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  const text = {
    create: {
      title: "Create school club",
      about: `Correct the name if you need to. ${waiting} will join and get a message.`,
      button: "Create club",
    },
    match: {
      title: `${school.name} already has a club`,
      about: `Choose its club. ${waiting} will join and get a message.`,
      button: "Move students to this club",
    },
    dismiss: {
      title: `Dismiss ${school.name}?`,
      about: `Use this when it isn't a real school. ${waiting} will be asked to choose again.`,
      button: "Dismiss",
    },
  }[action];

  return (
    <form onSubmit={onSubmit} className="space-y-6" noValidate>
      <DialogHeader>
        <DialogTitle className="text-heading-md">{text.title}</DialogTitle>
        <DialogDescription>{text.about}</DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      {action === "create" ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="school-name">School name</Label>
            <Input
              id="school-name"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="school-district">District</Label>
            <Select value={districtId} onValueChange={setDistrictId}>
              <SelectTrigger id="school-district">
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
          </div>
        </>
      ) : null}
      {action === "match" ? (
        <div className="space-y-2">
          <Label htmlFor="school-club">School club</Label>
          <Select value={clubId} onValueChange={setClubId}>
            <SelectTrigger id="school-club">
              <SelectValue placeholder="Choose a school club" />
            </SelectTrigger>
            <SelectContent>
              {choices.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name} · {c.district.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={saving}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : text.button}
        </Button>
      </DialogFooter>
    </form>
  );
}
