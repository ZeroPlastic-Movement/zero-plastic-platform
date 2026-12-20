"use client";

import { Suspense } from "react";
import { FullPageLoader } from "@/components/full-page-loader";
import { LettersPage } from "./letters-page";

export default function Page() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <LettersPage />
    </Suspense>
  );
}
