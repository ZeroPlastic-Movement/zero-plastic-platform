import { ClubOptions } from "@/components/club-options";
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
/** Super admin: the list across the clubs marked active. */
export const ACTIVE_CLUBS = "active";

export function ClubPicker({
  clubs,
  value,
  onChange,
}: {
  clubs: ClubListItem[];
  value: string;
  onChange: (id: string) => void;
}) {
  const active = clubs.filter(
    (c) => c.performing && c.status === "ACTIVE",
  ).length;
  return (
    <div className="w-[260px]">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label="Club">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_CLUBS}>All clubs</SelectItem>
          {active > 0 ? (
            <SelectItem value={ACTIVE_CLUBS}>
              All active clubs ({active})
            </SelectItem>
          ) : null}
          <ClubOptions clubs={clubs} />
        </SelectContent>
      </Select>
    </div>
  );
}
