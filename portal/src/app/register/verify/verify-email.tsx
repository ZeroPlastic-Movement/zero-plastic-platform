"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CircleCheckIcon } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { FormError } from "@/components/form-error";
import { api, errorMessage } from "@/lib/api";

export function VerifyEmail() {
  const token = useSearchParams().get("token");
  const [state, setState] = useState<
    "working" | "done" | "approved" | "failed"
  >("working");
  const [error, setError] = useState<string | null>(null);
  const sent = useRef(false);

  useEffect(() => {
    // The link works once, so only send it once (React may run effects twice in development).
    if (!token || sent.current) return;
    sent.current = true;
    api<{ status: string }>("/portal/register/verify", {
      method: "POST",
      body: { token },
      auth: false,
    })
      .then((r) => setState(r.status === "APPROVED" ? "approved" : "done"))
      .catch((err) => {
        setError(errorMessage(err));
        setState("failed");
      });
  }, [token]);

  if (!token || state === "failed") {
    return (
      <AuthShell title="We couldn't confirm your email">
        <FormError
          message={
            error ?? "This link isn't complete. Open it from your email again."
          }
        />
      </AuthShell>
    );
  }
  if (state === "working") {
    return <AuthShell title="Confirming your email…">{null}</AuthShell>;
  }
  return (
    <AuthShell title="Email confirmed">
      <div className="flex gap-3 rounded-md bg-success-light p-4 text-success">
        <CircleCheckIcon className="size-5 shrink-0" />
        <p className="text-body-md">
          {state === "approved"
            ? "You are already approved. Look for our email with the link to set your password, or choose “Forgot password” on the sign-in page."
            : "Thanks. The Zero Plastic team will review your details and email you when your portal access is ready."}
        </p>
      </div>
    </AuthShell>
  );
}
