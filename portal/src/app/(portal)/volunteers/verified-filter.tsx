import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const ANY_VERIFIED = "ANY";

/** What to send to the API: "true", "false", or nothing for both. */
export function verifiedParam(value: string): string | undefined {
  return value === ANY_VERIFIED ? undefined : value;
}

export function VerifiedFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="w-[210px]">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label="Verified">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY_VERIFIED}>Verified and unverified</SelectItem>
          <SelectItem value="true">Verified</SelectItem>
          <SelectItem value="false">Unverified</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}
