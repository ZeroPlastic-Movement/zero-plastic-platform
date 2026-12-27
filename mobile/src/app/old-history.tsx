import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Banner, BottomBar, Button, Field, Screen, TopBar, Txt, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { withoutClub } from '@/lib/club';
import { useSession } from '@/lib/session';
import { space } from '@/lib/theme';

// Ask the club's leaders (the head office without a club) to find the Volunteer's record in the previous app.
export default function OldHistory() {
  const toast = useToast();
  const { club } = useSession();
  const noClub = withoutClub(club);
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await api('/users/me/old-app', { method: 'POST', body: { email: email.trim(), mobile: mobile.trim(), note: note.trim() } });
      toast(noClub ? 'Sent to our team' : 'Sent to your leaders');
      router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      footer={
        <BottomBar>
          <Button label="Send" disabled={!email.trim() && !mobile.trim()} loading={busy} onPress={send} />
        </BottomBar>
      }
    >
      <TopBar title="Find my old app history" />
      <Txt style={{ marginBottom: space(4) }}>
        Enter the email or mobile number you used in our previous app. {noClub ? 'Our team checks' : 'Your club leaders check'} it and {noClub ? 'adds' : 'add'} your old marks and projects to this account.
      </Txt>
      <Field label="Email in the old app" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={200} />
      <Field label="Mobile number in the old app" value={mobile} onChangeText={setMobile} keyboardType="phone-pad" maxLength={30} />
      <Field label="Anything that helps us find you" optional value={note} onChangeText={setNote} multiline maxLength={500} placeholder="e.g. your university then, or a project you joined" />
      <View>{error ? <Banner tone="error" title={error} /> : null}</View>
    </Screen>
  );
}
