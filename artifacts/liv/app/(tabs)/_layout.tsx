import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import colors from '../../constants/colors';

const C = colors.light;
// A solid plum bar, so the tabs stand out from Liv's vanilla pages on every screen.
const BAR = C.primary;
const INACTIVE = '#CDB9D0';
const ACTIVE = C.primaryForeground;
const ACTIVE_PILL = '#76406F';

const tabs: { name: string; title: string; icon: keyof typeof Feather.glyphMap }[] = [
  { name: 'index', title: 'Home', icon: 'home' },
  { name: 'search', title: 'Search', icon: 'search' },
  { name: 'scan', title: 'Scan', icon: 'maximize' },
  { name: 'community', title: 'Community', icon: 'users' },
  { name: 'profile', title: 'Profile', icon: 'user' },
];

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const isWeb = Platform.OS === 'web';
  return <Tabs screenOptions={{
    headerShown: false,
    tabBarActiveTintColor: ACTIVE,
    tabBarInactiveTintColor: INACTIVE,
    tabBarLabelStyle: { fontSize: 10, fontFamily: 'Inter_600SemiBold', marginTop: -1 },
    tabBarStyle: {
      position: 'absolute', backgroundColor: BAR, borderTopWidth: 0, elevation: 0,
      height: 62 + (isWeb ? 26 : insets.bottom), paddingTop: 8, paddingBottom: isWeb ? 26 : Math.max(insets.bottom, 6),
    },
    tabBarBackground: () => <View style={[StyleSheet.absoluteFill, { backgroundColor: BAR }]}/>,
  }}>
    {tabs.map((tab) => <Tabs.Screen key={tab.name} name={tab.name} options={{
      title: tab.title,
      tabBarIcon: ({ focused }) => <View style={focused ? styles.activeIcon : styles.icon}>
        <Feather name={tab.icon} size={19} color={focused ? ACTIVE : INACTIVE}/>
      </View>,
      tabBarAccessibilityLabel: `${tab.title} tab`,
    }}/>)}
  </Tabs>;
}

const styles = StyleSheet.create({
  icon: { width: 38, height: 28, alignItems: 'center', justifyContent: 'center' },
  activeIcon: { width: 38, height: 28, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: ACTIVE_PILL },
});
