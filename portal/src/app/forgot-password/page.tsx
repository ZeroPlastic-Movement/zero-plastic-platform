"use client";

import { useState } from "react";
import Link from "next/link";
import { MailCheckIcon } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api("/portal/auth/forgot-password", {
        method: "POST",
        body: { email: email.trim() },
        auth: false,
      });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  if (sent) {
    return (
      <AuthShell title="Check your email">
        <div className="space-y-6">
          <div className="flex gap-3 rounded-md bg-success-light p-4 text-success">
            <MailCheckIcon className="size-5 shrink-0" />
            <p className="text-body-md">
              If <strong>{email.trim()}</strong> has a portal account,
              we&apos;ve sent a link to set a new password. The link works for
              60 minutes.
            </p>
          </div>
          <Button asChild variant="outline" size="lg" className="w-full">
            <Link href="/login/">Back to sign in</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Forgot your password?"
      subtitle="Enter your portal email and we'll send you a link to set a new one."
    >
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormError message={error} />
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </div>
        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={submitting || !email.trim()}
        >
          {submitting ? "Sending…" : "Send reset link"}
        </Button>
        <Link
          href="/login/"
          className="block text-center text-body-md-strong text-link hover:underline"
        >
          Back to sign in
        </Link>
      </form>
    </AuthShell>
  );
}
