"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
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
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import { uploadFile } from "@/lib/upload";
import type { ClubListItem, Partner, PartnerFields } from "@/lib/types";

const EMPTY: PartnerFields = {
  name: "",
  address: "",
  contactName: "",
  email: "",
  phone: "",
  logoUrl: null,
};

/** Register a new partner (pick the chapter) or edit one (sent for approval). */
export function PartnerDialog({
  open,
  partner,
  chapters,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  /** Null to register a new partner. */
  partner: Partner | null;
  chapters: ClubListItem[];
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const [f, setF] = useState<PartnerFields>(EMPTY);
  const [clubId, setClubId] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setF(
      partner
        ? { ...partner, ...(partner.pendingChanges ?? {}) }
        : { ...EMPTY },
    );
    setClubId(chapters.length === 1 ? chapters[0].id : "");
  }, [open, partner, chapters]);

  const set = (p: Partial<PartnerFields>) => setF((x) => ({ ...x, ...p }));
  const ready =
    f.name.trim().length >= 2 &&
    f.address.trim().length >= 3 &&
    f.contactName.trim().length >= 2 &&
    /.+@.+/.test(f.email) &&
    f.phone.trim().length >= 7 &&
    (partner || clubId);

  async function onLogo(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      set({ logoUrl: await uploadFile("partner-logos", file) });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function save() {
    setSaving(true);
    const fields = {
      name: f.name.trim(),
      address: f.address.trim(),
      contactName: f.contactName.trim(),
      email: f.email.trim(),
      phone: f.phone.trim(),
      logoUrl: f.logoUrl,
    };
    try {
      if (partner) {
        await api(`/portal/partners/${partner.id}`, {
          method: "PATCH",
          body: fields,
        });
        toast.success("Changes sent to the District Director for approval");
      } else {
        await api("/portal/partners", {
          method: "POST",
          body: { ...fields, clubId },
        });
        toast.success(
          "Partner registered. It waits for the District Director.",
        );
      }
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>
            {partner ? `Edit ${partner.name}` : "Register a partner"}
          </DialogTitle>
          <DialogDescription>
            {partner
              ? "Every change needs the District Director's approval. Until then, the approved details stay in use."
              : "Sponsors and collaborators are registered once. After the District Director approves them, any chapter can add them to projects."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          {!partner && chapters.length > 1 ? (
            <div className="space-y-2 sm:col-span-2">
              <Label>Registered by chapter</Label>
              <Select value={clubId} onValueChange={setClubId}>
                <SelectTrigger aria-label="Chapter">
                  <SelectValue placeholder="Pick a chapter" />
                </SelectTrigger>
                <SelectContent>
                  {chapters.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="partner-name">Organization name</Label>
            <Input
              id="partner-name"
              value={f.name}
              maxLength={160}
              onChange={(e) => set({ name: e.target.value })}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="partner-address">Address</Label>
            <Textarea
              id="partner-address"
              value={f.address}
              maxLength={400}
              rows={2}
              onChange={(e) => set({ address: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="partner-contact">Contact person</Label>
            <Input
              id="partner-contact"
              value={f.contactName}
              maxLength={120}
              onChange={(e) => set({ contactName: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="partner-phone">Mobile</Label>
            <Input
              id="partner-phone"
              value={f.phone}
              maxLength={20}
              placeholder="+94 77 123 4567"
              onChange={(e) => set({ phone: e.target.value })}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="partner-email">Email</Label>
            <Input
              id="partner-email"
              type="email"
              value={f.email}
              maxLength={200}
              onChange={(e) => set({ email: e.target.value })}
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Logo (Optional)</Label>
            <div className="flex items-center gap-3">
              {f.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={f.logoUrl}
                  alt=""
                  className="size-12 rounded-sm border object-contain"
                />
              ) : null}
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => void onLogo(e.target.files?.[0])}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
              >
                {uploading
                  ? "Uploading..."
                  : f.logoUrl
                    ? "Change logo"
                    : "Upload logo"}
              </Button>
              {f.logoUrl ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => set({ logoUrl: null })}
                >
                  Remove
                </Button>
              ) : null}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!ready || saving} onClick={() => void save()}>
            Send for approval
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
