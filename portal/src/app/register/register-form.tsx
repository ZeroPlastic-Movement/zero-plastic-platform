"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MailIcon } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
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

type Study = "UNDERGRADUATE" | "GRADUATED" | "NOT_A_STUDENT";

const EMPTY = {
  firstName: "",
  lastName: "",
  email: "",
  mobile: "",
  whatsapp: "",
  address: "",
  nicNumber: "",
  university: "",
  workplace: "",
};

export function RegisterForm() {
  const token = useSearchParams().get("token");
  const [linkState, setLinkState] = useState<"checking" | "ok" | "bad">(
    "checking",
  );
  const [linkError, setLinkError] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [study, setStudy] = useState<Study | "">("");
  const [sameWhatsapp, setSameWhatsapp] = useState(true);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    api("/portal/register/check", {
      method: "POST",
      body: { token },
      auth: false,
    })
      .then(() => setLinkState("ok"))
      .catch((err) => {
        setLinkError(errorMessage(err));
        setLinkState("bad");
      });
  }, [token]);

  if (!token || linkState === "bad") {
    return (
      <AuthShell
        title="This sign-up link doesn't work"
        subtitle={
          linkError ??
          "Open the link you were sent again, or ask the person who sent it for a new one."
        }
      >
        {null}
      </AuthShell>
    );
  }
  if (linkState === "checking") {
    return <AuthShell title="Opening your sign-up link…">{null}</AuthShell>;
  }
  if (sentTo) {
    return (
      <AuthShell title="Check your email">
        <div className="flex gap-3 rounded-md bg-success-light p-4 text-success">
          <MailIcon className="size-5 shrink-0" />
          <p className="text-body-md">
            You are registered. We sent a link to {sentTo}. Open it to confirm
            your email. The Zero Plastic team reviews your details and emails
            you when your access is ready.
          </p>
        </div>
      </AuthShell>
    );
  }

  const set =
    (key: keyof typeof EMPTY) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  const required: Array<keyof typeof EMPTY> = [
    "firstName",
    "lastName",
    "email",
    "mobile",
    "address",
    "nicNumber",
  ];
  if (!sameWhatsapp) required.push("whatsapp");
  if (study === "UNDERGRADUATE" || study === "GRADUATED")
    required.push("university");
  const missing = (k: keyof typeof EMPTY) => touched && !form[k].trim();

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (required.some((k) => !form[k].trim()) || !study) {
      setError("Fill in the fields marked as needed.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await api<{ email: string }>("/portal/register", {
        method: "POST",
        auth: false,
        body: {
          token,
          ...form,
          whatsapp: sameWhatsapp ? form.mobile : form.whatsapp,
          studyStatus: study,
          university: study === "NOT_A_STUDENT" ? "" : form.university,
        },
      });
      setSentTo(res.email);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  const field = (
    key: keyof typeof EMPTY,
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <div className="space-y-2">
      <Label htmlFor={key}>{label}</Label>
      <Input
        id={key}
        value={form[key]}
        onChange={set(key)}
        aria-invalid={required.includes(key) && missing(key)}
        {...props}
      />
      {required.includes(key) && missing(key) ? (
        <p className="text-body-sm text-error">Needed</p>
      ) : null}
    </div>
  );

  return (
    <AuthShell
      title="Register for portal access"
      subtitle="For Coordinators, Advisors, Presidents and District Directors. We review every registration."
    >
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormError message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          {field("firstName", "First name", { autoComplete: "given-name" })}
          {field("lastName", "Last name", { autoComplete: "family-name" })}
        </div>
        {field("email", "Email", { type: "email", autoComplete: "email" })}
        {field("mobile", "Mobile number", {
          type: "tel",
          autoComplete: "tel",
          placeholder: "+94 77 123 4567",
        })}
        <label className="flex items-center gap-3 text-body-md">
          <input
            type="checkbox"
            className="size-4"
            checked={sameWhatsapp}
            onChange={(e) => setSameWhatsapp(e.target.checked)}
          />
          My WhatsApp number is the same
        </label>
        {sameWhatsapp
          ? null
          : field("whatsapp", "WhatsApp number", { type: "tel" })}
        <div className="space-y-2">
          <Label htmlFor="address">Address</Label>
          <Textarea
            id="address"
            value={form.address}
            onChange={set("address")}
            autoComplete="street-address"
            aria-invalid={missing("address")}
          />
          {missing("address") ? (
            <p className="text-body-sm text-error">Needed</p>
          ) : null}
        </div>
        {field("nicNumber", "NIC or passport number")}
        <div className="space-y-2">
          <Label>University</Label>
          <Select value={study} onValueChange={(v) => setStudy(v as Study)}>
            <SelectTrigger
              aria-label="Study status"
              aria-invalid={touched && !study}
            >
              <SelectValue placeholder="Choose one" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="UNDERGRADUATE">
                I&apos;m an undergraduate
              </SelectItem>
              <SelectItem value="GRADUATED">I&apos;ve graduated</SelectItem>
              <SelectItem value="NOT_A_STUDENT">
                I didn&apos;t go to university
              </SelectItem>
            </SelectContent>
          </Select>
          {touched && !study ? (
            <p className="text-body-sm text-error">Needed</p>
          ) : null}
        </div>
        {study === "UNDERGRADUATE" || study === "GRADUATED"
          ? field("university", "University name")
          : null}
        {field("workplace", "Where you work now (if you work)", {
          autoComplete: "organization",
        })}
        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={submitting}
        >
          {submitting ? "Sending…" : "Register"}
        </Button>
      </form>
    </AuthShell>
  );
}
