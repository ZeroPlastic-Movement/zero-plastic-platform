import { Suspense } from "react";
import { EvaluatorWorkspace } from "./evaluator-workspace";

export default function EvaluatePage() {
  return (
    <Suspense>
      <EvaluatorWorkspace />
    </Suspense>
  );
}
