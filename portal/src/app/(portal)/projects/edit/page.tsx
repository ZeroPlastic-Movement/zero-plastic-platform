import { Suspense } from "react";
import { ProjectEditor } from "../project-editor";

export default function EditProjectPage() {
  return (
    <Suspense>
      <ProjectEditor />
    </Suspense>
  );
}
