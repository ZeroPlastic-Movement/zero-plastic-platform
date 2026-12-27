import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Avatar, Button, Icon, Row, SectionLabel, Txt, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { colors, radius, space } from '@/lib/theme';
import type { Feed, FeedNewsItem } from '@/lib/types';

/** News on top of the Feed: thanks, new levels, and projects people you know are going to. */
export function FeedNews({ news, onDone }: { news: NonNullable<Feed['news']>; onDone: (id: string) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function act(item: FeedNewsItem) {
    if (!item.action) return;
    if (item.action.kind === 'PROJECT') return router.push({ pathname: '/project/[id]', params: { id: item.projectId! } });
    setBusy(item.id);
    try {
      await api(`/users/me/feed/people/${item.person!.id}/thanks`, { method: 'POST', body: { kind: item.action.kind } });
      onDone(item.id);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <View>
      <SectionLabel>{news.title}</SectionLabel>
      {news.items.map((n) => (
        <Row key={n.id} gap={3} center={false} style={s.item}>
          {n.person ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Open ${n.person.name}’s profile`} onPress={() => router.push({ pathname: '/person/[id]', params: { id: n.person!.id } })}>
              <Avatar uri={n.person.imageUrl} name={n.person.name} verified={n.person.verified} size={44} />
            </Pressable>
          ) : (
            <View style={s.icon}>
              <Icon name="calendar" size={20} />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Txt v="bodyLg" color={colors.contrast}>
              <Txt v="bodyLgStrong" color={colors.contrast}>
                {n.bold}
              </Txt>{' '}
              {n.text}
            </Txt>
            {n.detail ? (
              <Txt v="bodySm" style={{ marginTop: space(1) }}>
                {n.detail}
              </Txt>
            ) : null}
            {n.action?.done ? (
              <Row gap={2} style={{ marginTop: space(3) }}>
                <Icon name="check" size={16} color={colors.success} />
                <Txt v="bodyMdStrong" color={colors.success}>
                  {n.action.doneLabel}
                </Txt>
              </Row>
            ) : n.action ? (
              <Button
                small
                kind={n.action.kind === 'PROJECT' ? 'primary' : 'outline'}
                label={n.action.label}
                loading={busy === n.id}
                icon={n.action.kind === 'PROJECT' ? undefined : <Icon name={n.action.kind === 'THANKS' ? 'heart' : 'award'} size={16} />}
                onPress={() => void act(n)}
                style={s.action}
              />
            ) : null}
          </View>
        </Row>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  item: { paddingVertical: space(4), borderBottomWidth: 1, borderBottomColor: colors.border },
  icon: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.successLight, alignItems: 'center', justifyContent: 'center' },
  action: { marginTop: space(3), alignSelf: 'flex-start', minHeight: 44 },
});
