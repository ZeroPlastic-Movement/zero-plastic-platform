import { Suspense } from "react";
import { ProjectsList } from "./projects-list";

export default function ProjectsPage() {
  return (
    <Suspense>
      <ProjectsList />
    </Suspense>
  );
}
