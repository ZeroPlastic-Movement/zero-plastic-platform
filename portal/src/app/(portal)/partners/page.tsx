import { Suspense } from "react";
import { PartnersHome } from "./partners-home";

export default function PartnersPage() {
  return (
    <Suspense>
      <PartnersHome />
    </Suspense>
  );
}
