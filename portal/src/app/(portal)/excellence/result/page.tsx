import { Suspense } from "react";
import { ResultPage } from "./result-page";

export default function ExcellenceResultPage() {
  return (
    <Suspense>
      <ResultPage />
    </Suspense>
  );
}
