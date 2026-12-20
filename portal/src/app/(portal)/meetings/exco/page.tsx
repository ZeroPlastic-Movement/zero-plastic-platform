"use client";

import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { ExcoRecord } from "./exco-record";

export default function Page() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <ExcoRecord />
    </Suspense>
  );
}
