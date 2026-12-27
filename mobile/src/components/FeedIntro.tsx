import { View } from 'react-native';
import { LegalLinks } from '@/components/LegalLinks';
import { Button, H, ListRow, Screen, Txt } from '@/components/ui';
import { colors, space } from '@/lib/theme';

/** Shown once, before the Feed opens the first time: who sees what, and the rules. */
export function FeedIntro({ onAgree }: { onAgree: () => void }) {
  return (
    <Screen>
      <H v="headingLg" style={{ marginTop: space(6) }}>
        Meet your network
      </H>
      <Txt v="bodyLg" style={{ marginTop: space(2), marginBottom: space(4) }}>
        The Feed shows the Volunteers you’ve met at projects, and shows you to them.
      </Txt>
      <ListRow icon="eye" title="What they see" subtitle="Your photo, name, level, marks and projects" />
      <ListRow icon="lock" title="What stays private" subtitle="Your phone number, email and birthday" />
      <ListRow icon="settings" title="You decide" subtitle="Hide yourself any time in Profile, Feed settings" />
      <ListRow icon="flag" title="Keep it kind" subtitle="Abuse isn’t tolerated. You can report or block anyone from their profile" />
      <View style={{ marginTop: space(6) }}>
        <Button label="Agree and open the Feed" onPress={onAgree} />
      </View>
      <Txt v="bodySm" center color={colors.mutedForeground} style={{ marginTop: space(4) }}>
        By opening the Feed you agree to the Terms of use.
      </Txt>
      <LegalLinks />
    </Screen>
  );
}
