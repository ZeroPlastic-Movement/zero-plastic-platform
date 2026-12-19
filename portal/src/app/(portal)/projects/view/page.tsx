import { Suspense } from "react";
import { ProjectDetails } from "./project-details";

export default function ProjectPage() {
  return (
    <Suspense>
      <ProjectDetails />
    </Suspense>
  );
}
