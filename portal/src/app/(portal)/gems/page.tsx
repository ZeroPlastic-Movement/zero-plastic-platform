import { Suspense } from "react";
import { GemsList } from "./gems-list";

export default function GemsPage() {
  return (
    <Suspense>
      <GemsList />
    </Suspense>
  );
}
