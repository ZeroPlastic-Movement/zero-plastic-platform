import { Suspense } from "react";
import { ExcellenceHub } from "./excellence-hub";

export default function ExcellencePage() {
  return (
    <Suspense>
      <ExcellenceHub />
    </Suspense>
  );
}
