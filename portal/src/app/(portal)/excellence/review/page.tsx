import { Suspense } from "react";
import { CasePage } from "./case-page";

export default function ReviewPage() {
  return (
    <Suspense>
      <CasePage />
    </Suspense>
  );
}
