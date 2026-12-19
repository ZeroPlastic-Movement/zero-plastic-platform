import { Suspense } from "react";
import { ProjectEditor } from "../project-editor";

export default function NewProjectPage() {
  return (
    <Suspense>
      <ProjectEditor />
    </Suspense>
  );
}
