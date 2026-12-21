import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { BadRequestError } from '../utils/errors';

// Award rules the super admin can change. Defaults are Claude's choices (the brief didn't set numbers).
export const SETTINGS = {
  LETTER_MIN_POINTS: { label: 'Volunteer points needed for a recommendation letter', default: 100, min: 0, max: 100000 },
  LETTER_MIN_PROJECTS: { label: 'Projects attended needed for a recommendation letter', default: 2, min: 0, max: 1000 },
} as const;
export type SettingKey = keyof typeof SETTINGS;

export async function getSetting(key: SettingKey): Promise<number> {
  const row = await prisma.appSetting.findUnique({ where: { key } });
  return typeof row?.value === 'number' ? row.value : SETTINGS[key].default;
}

export async function listSettings() {
  const rows = await prisma.appSetting.findMany({ where: { key: { in: Object.keys(SETTINGS) } } });
  const by = new Map(rows.map((r) => [r.key, r.value]));
  return (Object.keys(SETTINGS) as SettingKey[]).map((key) => ({
    key,
    label: SETTINGS[key].label,
    value: typeof by.get(key) === 'number' ? (by.get(key) as number) : SETTINGS[key].default,
    default: SETTINGS[key].default,
  }));
}

export async function setSettings(values: Record<string, number>, portalUserId: string) {
  for (const [key, value] of Object.entries(values)) {
    const def = SETTINGS[key as SettingKey];
    if (!def) throw new BadRequestError(`Unknown setting ${key}.`);
    if (!Number.isInteger(value) || value < def.min || value > def.max) throw new BadRequestError(`${def.label}: ${def.min} to ${def.max}.`);
    await prisma.appSetting.upsert({
      where: { key },
      create: { key, value: value as Prisma.InputJsonValue, updatedById: portalUserId },
      update: { value: value as Prisma.InputJsonValue, updatedById: portalUserId },
    });
  }
  return listSettings();
}
