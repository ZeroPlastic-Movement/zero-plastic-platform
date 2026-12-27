import * as WebBrowser from 'expo-web-browser';
import { LinkText, Row } from '@/components/ui';
import { space } from '@/lib/theme';

export const openTerms = () => void WebBrowser.openBrowserAsync('https://portal.zeroplasticmovement.org/terms/');
export const openPrivacy = () => void WebBrowser.openBrowserAsync('https://portal.zeroplasticmovement.org/privacy/');

/** Terms of use and Privacy policy, side by side. They wrap on small screens and large text. */
export function LegalLinks() {
  return (
    <Row gap={6} style={{ flexWrap: 'wrap', justifyContent: 'center', marginTop: space(3) }}>
      <LinkText label="Terms of use" icon={null} onPress={openTerms} />
      <LinkText label="Privacy policy" icon={null} onPress={openPrivacy} />
    </Row>
  );
}
