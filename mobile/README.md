# Zero Plastic Volunteer app

Expo (React Native) app for Volunteers. Screens follow the volunteer journey in the design pack.

- Run locally: `npm install`, then `EXPO_PUBLIC_API_URL=http://localhost:4000 npx expo start` (press `w` for web, or scan the QR code with Expo Go / a dev build).
- Checks: `npx tsc --noEmit` and `npx expo lint`.
- Android test builds: the `Mobile app` GitHub workflow builds an APK on every change. Builds from `main` are published as GitHub pre-releases named `mobile-build-<n>`.
- API URL comes from `EXPO_PUBLIC_API_URL`, falling back to `expo.extra.apiUrl` in `app.json`.
- Google sign-in turns on when `expo.extra.googleClientIds` is set in `app.json`; until then the app shows "coming soon". Apple sign-in shows on iOS only.
