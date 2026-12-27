import { type CountryCode, getCountryCallingCode, parsePhoneNumberFromString } from 'libphonenumber-js';
import { COUNTRY_NAMES } from './countries';

/** A mobile number as it is being typed: the chosen country, and the text in the box. */
export type PhoneEntry = { country: CountryCode; text: string };

export const HOME_COUNTRY: CountryCode = 'LK';

export const callingCode = (country: CountryCode) => `+${getCountryCallingCode(country)}`;

/** 🇱🇰 for LK: a flag is written with the two letters of the country. */
export const flag = (country: CountryCode) => String.fromCodePoint(...[...country].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

export const COUNTRIES = (Object.keys(COUNTRY_NAMES) as CountryCode[]).map((code) => ({ code, name: COUNTRY_NAMES[code], dial: callingCode(code) }));

// Places that share a code. The number alone doesn't always tell which one, so the largest is shown.
const SHARED: Record<string, CountryCode> = { '1': 'US', '7': 'RU', '39': 'IT', '44': 'GB', '47': 'NO', '61': 'AU', '212': 'MA', '262': 'RE', '290': 'SH', '358': 'FI', '590': 'GP', '599': 'CW' };

/** Contacts and autofill can add invisible characters and unusual spaces or dashes. */
const clean = (text: string) => text.normalize('NFKC').replace(/[^\d+]/g, '');

function parse({ country, text }: PhoneEntry) {
  const parsed = parsePhoneNumberFromString(clean(text), country);
  return parsed?.isValid() ? parsed : null;
}

/**
 * The full number (+94717901094), or null when it isn't a real one. For Sri Lanka 717901094,
 * 0717901094, 94717901094 and +94717901094 are all the same. A typed + or 00 code wins over the chosen country.
 */
export const fullNumber = (entry: PhoneEntry): string | null => parse(entry)?.number ?? null;

/** Once a number is complete: its own country, and the number as people there write it. */
export function tidyPhone(entry: PhoneEntry): PhoneEntry {
  const parsed = parse(entry);
  if (!parsed) return entry;
  const code = parsed.countryCallingCode;
  let country = entry.country;
  if (getCountryCallingCode(country) !== code) {
    // Canada and Kazakhstan can be told apart from the US and Russia by the number.
    country = (code === '1' || code === '7' ? parsed.country : undefined) ?? SHARED[code] ?? parsed.country ?? country;
  }
  return { country, text: parsed.formatNational() };
}

/** The entry for a saved number; empty, with Sri Lanka chosen, when there is none. */
export const phoneEntry = (saved?: string | null): PhoneEntry => tidyPhone({ country: HOME_COUNTRY, text: saved ?? '' });

export function phoneError({ country, text }: PhoneEntry): string {
  if (!clean(text)) return 'Enter your mobile number';
  return country === HOME_COUNTRY
    ? 'Enter a valid mobile number, like 071 234 5678. For another country, change the country first.'
    : `This isn’t a valid number for ${COUNTRY_NAMES[country]}. Check the number and the country.`;
}
