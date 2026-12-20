import { parsePhoneNumberFromString, CountryCode } from 'libphonenumber-js';
import { BadRequestError } from './errors';

// Shared lists for skills, interests and project causes. Volunteers and leaders can also type
// their own words; matching ignores case.

export const SKILLS = [
  'Photography',
  'Videography',
  'Graphic design',
  'Public speaking',
  'Research',
  'Social media',
  'Event management',
  'Software development',
  'Environmental education',
  'Fundraising',
  'Content writing',
  'Translation',
  'First aid',
  'Driving',
];

export const CAUSES = [
  'Beach and coastal clean-up',
  'River and lake clean-up',
  'Mangroves and tree planting',
  'Waste sorting and recycling',
  'Plastic awareness and education',
  'Marine and wildlife protection',
  'Community clean-up',
  'Upcycling and crafts',
  'Advocacy and policy',
];

/** Trims, drops empties and case-insensitive duplicates, and uses the preset spelling when one matches. */
export function cleanTags(values: string[] | undefined, presets: string[]): string[] | undefined {
  if (!values) return undefined;
  const byLower = new Map(presets.map((p) => [p.toLowerCase(), p]));
  const out = new Map<string, string>();
  for (const raw of values) {
    const v = raw.trim().replace(/\s+/g, ' ');
    if (!v) continue;
    out.set(v.toLowerCase(), byLower.get(v.toLowerCase()) ?? v);
  }
  return [...out.values()];
}

export function sameTag(a: string, b: string) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Any country's mobile number. Numbers without a country code are read as the given country
 * (Sri Lanka by default, so "077 123 4567" works). Saved in the international +94... form.
 */
export function normalizePhone(raw: string, country: string = 'LK'): string {
  const parsed = parsePhoneNumberFromString(raw.trim(), (country.toUpperCase() as CountryCode) || 'LK');
  if (!parsed || !parsed.isValid()) {
    throw new BadRequestError('Enter a valid mobile number. Add the country code if it isn’t a Sri Lankan number.');
  }
  return parsed.number;
}
