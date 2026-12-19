import { Loader2Icon } from "lucide-react";

export function FullPageLoader() {
  return (
    <div
      className="flex min-h-screen items-center justify-center"
      aria-busy="true"
    >
      <Loader2Icon
        className="size-8 animate-spin text-icon-default"
        aria-label="Loading"
      />
    </div>
  );
}
