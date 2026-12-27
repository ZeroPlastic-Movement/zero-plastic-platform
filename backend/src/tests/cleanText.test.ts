import { completeDetailsSchema, updateProfileSchema } from '../utils/schemas';
import { isCleanText } from '../utils/cleanText';

describe('Offensive words in names and bios', () => {
  it('refuses them as whole words, in any case', () => {
    for (const t of ['Fuck You', 'you FUCKING idiot', 'a bitch.', 'ｆｕｃｋ']) expect(isCleanText(t)).toBe(false);
    expect(updateProfileSchema.validate({ bio: 'I am a bitch' }).error?.message).toMatch(/offensive words/);
    expect(completeDetailsSchema.validate({ name: 'Fuck You', phone: '0771234567', birthday: '2000-01-01' }).error?.message).toMatch(/offensive words/);
  });

  it('lets real names and words through', () => {
    for (const t of ['Dick Cocker', 'Dikshita Perera', 'Nishit Shah', 'Harshit Kumar', 'Scunthorpe', 'Fukuda Aiko', 'නිමල් පෙරේරා', 'கவிதா', ''])
      expect(isCleanText(t)).toBe(true);
    expect(updateProfileSchema.validate({ name: 'Harshit de Silva', bio: '' }).error).toBeUndefined();
  });
});
