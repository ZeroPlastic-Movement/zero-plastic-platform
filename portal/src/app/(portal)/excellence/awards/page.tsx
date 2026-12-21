import { Suspense } from "react";
import { AwardsPage } from "./awards-page";

export default function Page() {
  return (
    <Suspense>
      <AwardsPage />
    </Suspense>
  );
}
