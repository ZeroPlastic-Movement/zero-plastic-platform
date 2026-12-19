"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CircleCheckIcon } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { FormError } from "@/components/form-error";
import { PasswordInput } from "@/components/password-input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { api, clearTokens, errorMessage } from "@/lib/api";

const MIN_LENGTH = 10;
const MAX_LENGTH = 72;

export function SetPasswordForm() {
  const token = useSearchParams().get("token");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const tooShort = password.length < MIN_LENGTH;
  const tooLong = password.length > MAX_LENGTH;
  const mismatch = confirm.length > 0 && confirm !== password;

  if (!token) {
    return (
      <AuthShell
        title="This link isn't complete"
        subtitle="Open the link from your email again, or ask for a new one."
      >
        <Button asChild size="lg" className="w-full">
          <Link href="/forgot-password/">Get a new link</Link>
        </Button>
      </AuthShell>
    );
  }

  if (done) {
    return (
      <AuthShell title="Password set">
        <div className="space-y-6">
          <div className="flex gap-3 rounded-md bg-success-light p-4 text-success">
            <CircleCheckIcon className="size-5 shrink-0" />
            <p className="text-body-md">
              Your password is saved. Sign in with your email and new password.
            </p>
          </div>
          <Button asChild size="lg" className="w-full">
            <Link href="/login/">Sign in</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (tooShort || tooLong || confirm !== password) return;
    setError(null);
    setSubmitting(true);
    try {
      await api("/portal/auth/set-password", {
        method: "POST",
        body: { token, password },
        auth: false,
      });
      // The API signs the account out everywhere after a password change.
      clearTokens();
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  const linkExpired = error?.toLowerCase().includes("expired");

  return (
    <AuthShell
      title="Set your password"
      subtitle={`Choose a password with at least ${MIN_LENGTH} characters.`}
    >
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <FormError message={error} />
        {linkExpired ? (
          <Link
            href="/forgot-password/"
            className="block text-body-md-strong text-link hover:underline"
          >
            Get a new link
          </Link>
        ) : null}
        <div className="space-y-2">
          <Label htmlFor="password">New password</Label>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={touched && (tooShort || tooLong)}
            aria-describedby="password-help"
          />
          <p
            id="password-help"
            className={
              touched && (tooShort || tooLong)
                ? "text-body-sm text-error"
                : "text-body-sm text-muted-foreground"
            }
          >
            {tooLong
              ? `Use ${MAX_LENGTH} characters or fewer`
              : `At least ${MIN_LENGTH} characters`}
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm">Confirm password</Label>
          <PasswordInput
            id="confirm"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            aria-invalid={(touched || confirm.length > 0) && mismatch}
          />
          {mismatch ? (
            <p className="text-body-sm text-error">
              Passwords don&apos;t match
            </p>
          ) : null}
        </div>
        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={submitting || !password || !confirm}
        >
          {submitting ? "Saving…" : "Set password"}
        </Button>
      </form>
    </AuthShell>
  );
}
