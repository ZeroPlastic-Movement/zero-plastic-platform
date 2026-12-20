import type { GemClaim } from '@/lib/types';
import { Tag } from './ui';

export function claimTag(c: GemClaim) {
  if (c.status === 'APPROVED') return <Tag label={`+${c.gems ?? 0} gems`} tone="success" />;
  if (c.status === 'REJECTED') return <Tag label="Rejected" tone="error" />;
  return <Tag label="Waiting" tone="amber" />;
}
