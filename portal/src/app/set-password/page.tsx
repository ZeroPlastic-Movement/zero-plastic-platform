import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { SetPasswordForm } from "./set-password-form";

export default function SetPasswordPage() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <SetPasswordForm />
    </Suspense>
  );
}
