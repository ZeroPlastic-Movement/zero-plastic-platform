import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { VerifyEmail } from "./verify-email";

export default function VerifyPage() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <VerifyEmail />
    </Suspense>
  );
}
