// The signed-in, unlocked tab bar (DESIGN.md section 8): Scan, History, Settings. Selected tab =
// accent icon and label with an accent underline; the others use textSecondary.
import { Tabs } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '../../src/components/Icon';
import { useTheme } from '../../src/theme/ThemeProvider';
import {
  BORDER_WIDTH,
  HEADER_MAX_FONT_SIZE_MULTIPLIER,
  SPACING,
  TYPOGRAPHY,
} from '../../src/theme/tokens';

const TAB_ICON_SIZE = 24;
const SELECTED_UNDERLINE_HEIGHT = 2;

interface TabDefinition {
  routeName: string;
  title: string;
  iconName: IconName;
  selectedIconName: IconName;
}

const TAB_DEFINITIONS: readonly TabDefinition[] = [
  { routeName: 'index', title: 'Scan', iconName: 'scan-outline', selectedIconName: 'scan' },
  { routeName: 'history', title: 'History', iconName: 'time-outline', selectedIconName: 'time' },
  {
    routeName: 'settings',
    title: 'Settings',
    iconName: 'settings-outline',
    selectedIconName: 'settings',
  },
];

function TabLabel({
  title,
  isFocused,
  color,
}: {
  title: string;
  isFocused: boolean;
  color: string;
}) {
  return (
    <View style={styles.labelContainer}>
      <Text
        maxFontSizeMultiplier={HEADER_MAX_FONT_SIZE_MULTIPLIER}
        style={[styles.label, { color }]}
      >
        {title}
      </Text>
      <View
        style={[styles.selectedUnderline, { backgroundColor: isFocused ? color : 'transparent' }]}
      />
    </View>
  );
}

export default function TabsLayout() {
  const { colors } = useTheme();
  const getTabColor = (isFocused: boolean) => (isFocused ? colors.accent : colors.textSecondary);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          borderTopWidth: BORDER_WIDTH.card,
        },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      {TAB_DEFINITIONS.map(({ routeName, title, iconName, selectedIconName }) => (
        <Tabs.Screen
          key={routeName}
          name={routeName}
          options={{
            title,
            tabBarAccessibilityLabel: title,
            tabBarIcon: ({ focused }) => (
              <Icon
                name={focused ? selectedIconName : iconName}
                size={TAB_ICON_SIZE}
                color={getTabColor(focused)}
              />
            ),
            tabBarLabel: ({ focused }) => (
              <TabLabel title={title} isFocused={focused} color={getTabColor(focused)} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  labelContainer: {
    alignItems: 'center',
    gap: SPACING.xs / 2,
  },
  label: {
    ...TYPOGRAPHY.support,
    fontWeight: '600',
  },
  selectedUnderline: {
    alignSelf: 'stretch',
    height: SELECTED_UNDERLINE_HEIGHT,
    borderRadius: SELECTED_UNDERLINE_HEIGHT,
  },
});
