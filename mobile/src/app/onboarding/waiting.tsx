import { useState } from 'react';
import { View } from 'react-native';
import { Button, Icon, Popup, Screen, Txt, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { goHome, useSession } from '@/lib/session';
import { colors, space } from '@/lib/theme';

// Onboarding 14: waiting for the university club's leaders. No app access until they reply.
export default function Waiting() {
  const { club, reload, signOut } = useSession();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [checking, setChecking] = useState(false);
  return (
    <Screen onRefresh={() => goHome(reload)}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(4) }}>
        <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: colors.warningLight, alignItems: 'center', justifyContent: 'center', marginBottom: space(6) }}>
          <Icon name="clock" size={40} color={colors.warning} />
        </View>
        <Txt v="headingLg" color={colors.contrast} center>
          Waiting for approval
        </Txt>
        <Txt v="bodyLg" center style={{ marginTop: space(3) }}>
          You asked to join {club?.pendingRequest?.clubName ?? 'the club'}. Its leaders will reply soon, and we’ll send you a notification when they do.
        </Txt>
      </View>
      <Button
        label="Check again"
        loading={checking}
        onPress={async () => {
          setChecking(true);
          await goHome(reload);
          setChecking(false);
        }}
      />
      <Button kind="ghost" label="Cancel request" onPress={() => setConfirm(true)} style={{ marginTop: space(2) }} />
      <Button kind="ghost" label="Log out" onPress={() => void signOut()} />
      <Popup visible={confirm} onClose={() => setConfirm(false)} icon="x-circle" iconTone="error" title="Cancel your request?" body="You can then pick another club.">
        <Button
          kind="danger"
          label="Cancel request"
          onPress={async () => {
            try {
              await api('/clubs/me/request', { method: 'DELETE' });
              setConfirm(false);
              await goHome(reload);
            } catch (e) {
              toast((e as Error).message, 'error');
            }
          }}
        />
        <Button kind="ghost" label="Keep waiting" onPress={() => setConfirm(false)} />
      </Popup>
    </Screen>
  );
}
