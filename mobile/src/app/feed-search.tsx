import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Avatar, Card, ErrorState, Field, ListSkeleton, Row, Screen, TopBar, Txt } from '@/components/ui';
import { dayDate, num, shortDate } from '@/lib/format';
import { colors, space } from '@/lib/theme';
import type { FeedSearch } from '@/lib/types';
import { useApi } from '@/lib/useApi';

// Search in the Feed: only Volunteers you've met, by name or project.
export default function SearchNetwork() {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  // Waits for a short pause in typing before asking the server.
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  const res = useApi<FeedSearch>(q ? '/users/me/feed/search' : null, { q });

  return (
    <Screen>
      <TopBar title="Search your network" />
      <Field label="Name or project" value={text} onChangeText={setText} autoFocus autoCorrect={false} returnKeyType="search" maxLength={80} />
      {!q ? null : res.loading ? (
        <ListSkeleton rows={3} h={72} />
      ) : !res.data ? (
        <ErrorState message={res.error?.message ?? 'Please try again.'} onRetry={res.reload} />
      ) : (
        <>
          <Txt v="bodySm">
            {num(res.data.found)} of your {num(res.data.total)}
          </Txt>
          {res.data.items.map((p) => (
            <PersonRow key={p.id} person={p} />
          ))}
        </>
      )}
      <View style={{ marginTop: space(6) }}>
        <Card>
          <Txt v="bodyMdStrong" color={colors.contrast}>
            Can’t find someone?
          </Txt>
          <Txt style={{ marginTop: space(1) }}>Only Volunteers you’ve met at a project or worked with on a committee show here.</Txt>
        </Card>
      </View>
    </Screen>
  );
}

function PersonRow({ person: p }: { person: FeedSearch['items'][number] }) {
  const date = p.date ? (new Date(p.date).getFullYear() === new Date().getFullYear() ? dayDate(p.date) : shortDate(p.date)) : null;
  return (
    <Card tone="white" onPress={() => router.push({ pathname: '/person/[id]', params: { id: p.id } })} style={{ marginTop: space(3) }}>
      <Row gap={3}>
        <Avatar uri={p.imageUrl} name={p.name} verified={p.verified} size={52} />
        <View style={{ flex: 1 }}>
          <Txt v="bodyLgStrong" color={colors.contrast}>
            {p.name}
          </Txt>
          <Txt v="bodySm" style={{ marginTop: 2 }}>
            {[p.project, date].filter(Boolean).join(', ')}
          </Txt>
        </View>
      </Row>
    </Card>
  );
}
