import { Suspense } from "react";
import { InvestigationsPage } from "./investigations-page";

export default function Page() {
  return (
    <Suspense>
      <InvestigationsPage />
    </Suspense>
  );
}
