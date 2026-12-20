import { Suspense } from "react";
import { ExcoHome } from "./exco-home";

export default function ExcoPage() {
  return (
    <Suspense>
      <ExcoHome />
    </Suspense>
  );
}
