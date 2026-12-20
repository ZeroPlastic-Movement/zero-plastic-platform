import { Suspense } from "react";
import { DashboardHome } from "./dashboard-home";

export default function DashboardPage() {
  return (
    <Suspense>
      <DashboardHome />
    </Suspense>
  );
}
