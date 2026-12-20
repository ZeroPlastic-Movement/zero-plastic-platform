// The 25 administrative districts of Sri Lanka. Each gets a special district club
// (e.g. "Colombo District Club") where corporates and other non-students join.
export const SRI_LANKA_DISTRICTS = [
  'Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha', 'Hambantota', 'Jaffna',
  'Kalutara', 'Kandy', 'Kegalle', 'Kilinochchi', 'Kurunegala', 'Mannar', 'Matale', 'Matara', 'Monaragala',
  'Mullaitivu', 'Nuwara Eliya', 'Polonnaruwa', 'Puttalam', 'Ratnapura', 'Trincomalee', 'Vavuniya',
] as const;

/** "Colombo" (or "Colombo District") gives "Colombo District Club". */
export function districtClubName(district: string) {
  return `${district.trim().replace(/\s+district$/i, '')} District Club`;
}
