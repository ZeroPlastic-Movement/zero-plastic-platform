import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ClubListItem } from "@/lib/types";

/** Value of `?clubId=` (and of the picker) for the list across clubs. */
export const ALL_CLUBS = "all";

export function ClubPicker({
  clubs,
  value,
  onChange,
}: {
  clubs: ClubListItem[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="w-[260px]">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label="Club">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_CLUBS}>All clubs</SelectItem>
          {clubs.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
