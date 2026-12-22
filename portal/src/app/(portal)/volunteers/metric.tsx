import { Skeleton } from "@/components/ui/skeleton";

export function Metric({
  label,
  value,
}: {
  label: string;
  value: number | undefined;
}) {
  return (
    <div className="rounded-md border bg-card p-4">
      {value === undefined ? (
        <Skeleton className="h-8 w-16" />
      ) : (
        <p className="text-number-md text-contrast">{value.toLocaleString()}</p>
      )}
      <p className="mt-1 text-body-sm">{label}</p>
    </div>
  );
}
