"use client";

import { useState } from "react";
import Link from "next/link";
import { CircleCheckIcon } from "lucide-react";
import { FormError } from "@/components/form-error";
import { PublicShell } from "@/components/public-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";

type Step = "email" | "code" | "done";

export function DeleteAccount() {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api("/auth/email/request-code", { method: "POST", body: { email: email.trim() }, auth: false });
      setStep("code");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api("/auth/email/delete-account", {
        method: "POST",
        body: { email: email.trim(), code: code.trim() },
        auth: false,
      });
      setStep("done");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <PublicShell title="Delete your ZeroPlastic One account">
      {step === "done" ? (
        <div className="flex gap-3 rounded-md bg-success-light p-4 text-success" role="status">
          <CircleCheckIcon className="size-5 shrink-0" />
          <p className="text-body-md">
            If <strong>{email.trim()}</strong> had a Volunteer account, it&apos;s now deleted and you&apos;re signed
            out on every phone. You can uninstall the app.
          </p>
        </div>
      ) : (
        <>
          <div className="space-y-3 text-body-md text-foreground">
            <p>
              You can delete your account in the app: open <strong>Profile</strong> and tap{" "}
              <strong>Delete my account</strong>. If you can&apos;t use the app, do it here with the email of your
              account. We&apos;ll send you a 6-digit code to check it&apos;s you.
            </p>
            <p className="font-semibold">What happens when you delete your account</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                Deleted: your name, email, phone, photo, birthday, bio, skills, interests, sign-in links (Google,
                Apple, email), phone alerts and your RSVPs to upcoming projects.
              </li>
              <li>
                Kept without your name: past attendance, volunteer points and gems, so club and project totals
                stay right. They can&apos;t be linked back to you.
              </li>
              <li>You leave your club. Signing up again later with the same email starts a new, empty account.</li>
            </ul>
          </div>

          {step === "email" ? (
            <form onSubmit={sendCode} className="space-y-5" noValidate>
              <FormError message={error} />
              <div className="space-y-2">
                <Label htmlFor="email">Your account email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>
              <Button type="submit" size="lg" className="w-full" disabled={busy || !email.trim()}>
                {busy ? "Sending…" : "Send me a code"}
              </Button>
            </form>
          ) : (
            <form onSubmit={deleteAccount} className="space-y-5" noValidate>
              <FormError message={error} />
              <p className="text-body-md">
                We sent a 6-digit code to <strong>{email.trim()}</strong>. It works for a few minutes.
              </p>
              <div className="space-y-2">
                <Label htmlFor="code">Code</Label>
                <Input
                  id="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="123456"
                />
              </div>
              <Button
                type="submit"
                size="lg"
                variant="destructive"
                className="w-full"
                disabled={busy || code.trim().length !== 6}
              >
                {busy ? "Deleting…" : "Delete my account for good"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="w-full"
                onClick={() => {
                  setStep("email");
                  setCode("");
                  setError(null);
                }}
              >
                Use a different email
              </Button>
            </form>
          )}
          <p className="text-body-sm text-muted-foreground">
            Read how we use your data in our{" "}
            <Link href="/privacy/" className="text-link hover:underline">
              privacy policy
            </Link>
            . Need help? Email{" "}
            <a href="mailto:info@zeroplastic.lk" className="text-link hover:underline">
              info@zeroplastic.lk
            </a>
            .
          </p>
        </>
      )}
    </PublicShell>
  );
}
