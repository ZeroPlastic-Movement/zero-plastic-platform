"use client";

import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { RetentionPage } from "./retention-page";

export default function Page() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <RetentionPage />
    </Suspense>
  );
}
