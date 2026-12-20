import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { RegisterForm } from "./register-form";

export default function RegisterPage() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <RegisterForm />
    </Suspense>
  );
}
