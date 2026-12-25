import { Redirect } from 'expo-router';

/** A link the app doesn't know opens the Volunteer's usual first screen. */
export default function NotFound() {
  return <Redirect href="/" />;
}
