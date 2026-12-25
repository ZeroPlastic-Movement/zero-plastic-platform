import { CustomHelpers } from 'joi';

// Names and bios are seen by other Volunteers, so the clearest swear words and slurs are refused when saved.
// Whole words only, and nothing that is also a real surname: reports and hiding in the portal catch the rest.
const NOT_ALLOWED = [
  'fuck\\w*', 'motherfuck\\w*', 'shit', 'shitty', 'bullshit', 'bitch', 'bitches', 'asshole\\w*', 'arsehole\\w*', 'cunt\\w*', 'whore\\w*', 'slut\\w*',
  'nigger\\w*', 'nigga\\w*', 'faggot\\w*', 'rapist', 'porn\\w*', 'hukanna', 'huththa', 'pakaya', 'thevidiya',
];
const PATTERN = new RegExp(`(?<![\\p{L}\\p{N}])(?:${NOT_ALLOWED.join('|')})(?![\\p{L}\\p{N}])`, 'iu');

export const isCleanText = (text: string) => !PATTERN.test(text.normalize('NFKC'));

/** For Joi's `.custom()`. */
export function cleanText(value: string, helpers: CustomHelpers) {
  return isCleanText(value) ? value : helpers.message({ custom: 'Please remove the offensive words. Other Volunteers can see this.' });
}
