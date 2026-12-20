"use client";

import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { ClubRecord } from "./club-record";

export default function Page() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <ClubRecord />
    </Suspense>
  );
}
