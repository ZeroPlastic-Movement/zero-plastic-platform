import { Suspense } from "react";
import { ClaimReview } from "./claim-review";

export default function ClaimReviewPage() {
  return (
    <Suspense>
      <ClaimReview />
    </Suspense>
  );
}
