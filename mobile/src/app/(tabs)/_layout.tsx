import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { Redirect, Tabs } from 'expo-router';
import { useEffect } from 'react';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { registerPush } from '@/lib/push';
import { homeFor, useSession } from '@/lib/session';
import { colors, fonts } from '@/lib/theme';

// Bottom navigation: Home, Projects, Feed, Gems, Profile. The club page opens from Home.
export default function TabsLayout() {
  const { status, me, club } = useSession();
  const insets = useSafeAreaInsets();
  // Keeps the labels above the phone's own navigation buttons or swipe bar.
  const below = Math.max(insets.bottom + 4, 8);
  useEffect(() => {
    if (status === 'signedIn') void registerPush();
  }, [status]);

  if (status === 'offline') return <Redirect href="/" />;
  if (status === 'signedOut') return <Redirect href="/welcome" />;
  if (status === 'signedIn' && homeFor(me, club) !== '/home') return <Redirect href={homeFor(me, club) as never} />;

  const icon = (name: keyof typeof Feather.glyphMap) => {
    const TabIcon = ({ color }: { color: ColorValue }) => <Feather name={name} size={24} color={color as string} />;
    return TabIcon;
  };
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.white,
        tabBarStyle: { backgroundColor: colors.brandDark, borderTopWidth: 0, height: 64 + below, paddingTop: 8, paddingBottom: below },
        tabBarLabelStyle: { fontFamily: fonts.regular, fontSize: 12, marginTop: 4 },
      }}
    >
      <Tabs.Screen name="home" options={{ title: 'Home', tabBarIcon: icon('home') }} />
      <Tabs.Screen name="projects" options={{ title: 'Projects', tabBarIcon: icon('briefcase') }} />
      <Tabs.Screen name="feed" options={{ title: 'Feed', tabBarIcon: icon('users') }} />
      <Tabs.Screen
        name="gems"
        options={{ title: 'Gems', tabBarIcon: ({ color }) => <MaterialCommunityIcons name="diamond-outline" size={24} color={color as string} /> }}
      />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('user') }} />
    </Tabs>
  );
}
