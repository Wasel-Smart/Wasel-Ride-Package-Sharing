import React, { useCallback, useMemo, useRef } from 'react';
import { Animated, Dimensions, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { createBottomTabNavigator, type BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, motion, radii, spacing, typography } from '../theme';
import { pageTransitions } from '../animations';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const Tab = createBottomTabNavigator();

const iconByRoute: Record<string, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap]> = {
  Home: ['home-outline', 'home'],
  Rides: ['car-outline', 'car'],
  Packages: ['cube-outline', 'cube'],
  Wallet: ['card-outline', 'card'],
  Profile: ['person-outline', 'person'],
};

const tabLabels: Record<string, string> = {
  Home: 'nav.home',
  Rides: 'nav.rides',
  Packages: 'nav.packages',
  Wallet: 'nav.wallet',
  Profile: 'nav.profile',
};

export function createTabNavigator(t: (key: string) => string) {
  return function TabNavigator() {
    const insets = useSafeAreaInsets();
    const tabBarHeight = 56 + insets.bottom;

    // Animated indicator for active tab
    const indicatorAnim = useRef(new Animated.Value(0)).current;
    const tabWidth = SCREEN_WIDTH / 5;

    const getTabScreenOptions = useCallback(
      ({ route }: { route: { name: string } }): BottomTabNavigationOptions => {
        const pair = iconByRoute[route.name] ?? ['ellipse-outline', 'ellipse'];
        const index = Object.keys(tabLabels).indexOf(route.name);

        return {
          tabBarActiveTintColor: colors.primary,
          tabBarHideOnKeyboard: true,
          tabBarInactiveTintColor: colors.textMuted,
          tabBarLabelStyle: {
            fontSize: typography.caption.fontSize,
            fontWeight: '700',
            marginTop: spacing.xs,
          },
          tabBarIcon: ({ focused, color }: { focused: boolean; color: string }) => (
            <View style={styles.iconWrapper}>
              <Ionicons name={focused ? pair[1] : pair[0]} size={26} color={color} />
            </View>
          ),
          tabBarButtonTestID: `${route.name.toLowerCase()}-tab`,
          headerShown: false,
        };
      },
      [],
    );

    return (
      <Tab.Navigator
        initialRouteName="Home"
        screenOptions={getTabScreenOptions}
        tabBarOptions={{
          activeTintColor: colors.primary,
          inactiveTintColor: colors.textMuted,
          labelStyle: {
            fontSize: typography.caption.fontSize,
            fontWeight: '700',
            marginTop: spacing.xs,
          },
          style: {
            backgroundColor: colors.surface,
            borderTopColor: colors.line,
            borderTopWidth: 1.5,
            height: tabBarHeight,
            paddingBottom: insets.bottom + 4,
            paddingTop: 6,
          },
        }}
      >
        <Tab.Screen name="Home" component={() => null} options={{ title: t(tabLabels.Home) }} />
        <Tab.Screen name="Rides" component={() => null} options={{ title: t(tabLabels.Rides) }} />
        <Tab.Screen name="Packages" component={() => null} options={{ title: t(tabLabels.Packages) }} />
        <Tab.Screen name="Wallet" component={() => null} options={{ title: t(tabLabels.Wallet) }} />
        <Tab.Screen name="Profile" component={() => null} options={{ title: t(tabLabels.Profile) }} />
      </Tab.Navigator>
    );
  };
}

/**
 * Custom animated tab bar with sliding indicator
 */
export function AnimatedTabBar({
  state,
  descriptors,
  navigation,
  isRTL = false,
}: {
  state: any;
  descriptors: any;
  navigation: any;
  isRTL?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const tabBarHeight = 56 + insets.bottom;
  const indicatorAnim = useRef(new Animated.Value(0)).current;
  const tabWidth = SCREEN_WIDTH / 5;

  // Animate indicator when route changes
  React.useEffect(() => {
    const targetIndex = state.routes.findIndex((r: any) => r.name === state.routes[state.index].name);
    Animated.timing(indicatorAnim, {
      toValue: targetIndex,
      duration: motion.durations.normal,
      easing: motion.easing.spring,
      useNativeDriver: true,
    }).start();
  }, [state.index, indicatorAnim, state.routes]);

  return (
    <View style={[{ height: tabBarHeight }, styles.tabBar]}>
      <Animated.View
        style={[
          styles.indicator,
          {
            transform: [
              {
                translateX: indicatorAnim.interpolate({
                  inputRange: [0, 1, 2, 3, 4],
                  outputRange: [0, tabWidth, tabWidth * 2, tabWidth * 3, tabWidth * 4],
                }),
              },
            ],
          },
        ]}
      />

      {state.routes.map((route: any, index: number) => {
        const { options } = descriptors[route.key];
        const label = options.tabBarLabel ?? tabLabels[route.name] ?? route.name;
        const pair = iconByRoute[route.name] ?? ['ellipse-outline', 'ellipse'];
        const focused = index === state.index;

        return (
          <Pressable
            key={route.key}
            onPress={() => {
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!event.defaultPrevented) {
                navigation.navigate(route.name);
              }
            }}
            onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            accessibilityRole="button"
            accessibilityState={focused ? { selected: true } : {}}
            accessibilityLabel={label}
            hitSlop={touch.hitSlop}
            style={[
              styles.tabButton,
              { width: tabWidth },
              focused && styles.tabButtonActive,
            ]}
            testID={`${route.name.toLowerCase()}-tab`}
          >
            <View style={styles.iconWrapper}>
              <Ionicons
                name={focused ? pair[1] : pair[0]}
                size={26}
                color={focused ? colors.primary : colors.textMuted}
              />
            </View>
            <Animated.Text
              style={[
                styles.tabLabel,
                {
                  color: focused ? colors.primary : colors.textMuted,
                  opacity: focused ? 1 : 0.7,
                  transform: [
                    {
                      translateY: focused ? 0 : 4,
                    },
                  ],
                },
              ]}
            >
              {label}
            </Animated.Text>
          </Pressable>
        );
      })}
    </View>
  );
}

import { touch } from '../../../packages/shared/src/design-tokens';

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: colors.surface,
    borderTopColor: colors.line,
    borderTopWidth: 1.5,
    flexDirection: 'row',
    overflow: 'hidden',
    position: 'relative',
  },
  indicator: {
    backgroundColor: colors.primary,
    borderRadius: radii.sm,
    top: 0,
    height: 3,
    position: 'absolute',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.75,
    shadowRadius: 8,
    width: '20%',
  },
  tabButton: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingBottom: 4,
    paddingTop: 8,
  },
  tabButtonActive: {
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    borderRadius: 14,
    marginHorizontal: 4,
    marginVertical: 4,
  },
  iconWrapper: {
    alignItems: 'center',
    height: 28,
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: typography.caption.fontSize,
    fontWeight: '700',
    lineHeight: typography.caption.lineHeight,
    marginTop: spacing.xs,
  },
});

/**
 * Stack navigator screen options with Wasel-branded transitions
 */
export const stackScreenOptions = {
  animation: 'slide_from_right' as const,
  contentStyle: { backgroundColor: colors.bg },
  headerBackTitleVisible: false,
  headerShadowVisible: false,
  headerStyle: { backgroundColor: colors.bg },
  headerTintColor: colors.primary,
  headerTitleAlign: 'center' as const,
  headerTitleStyle: { color: colors.textPrimary, fontWeight: '900' },
  ...pageTransitions.waselBranded,
} as const;

/**
 * Modal presentation options
 */
export const modalOptions = {
  presentation: 'transparent' as const,
  animation: 'fade' as const,
  cardStyle: { backgroundColor: 'transparent' },
  headerShown: false,
} as const;

/**
 * Bottom sheet presentation options
 */
export const bottomSheetOptions = {
  presentation: 'transparent' as const,
  animation: 'slide_from_bottom' as const,
  cardStyle: { backgroundColor: 'transparent' },
  headerShown: false,
  ...pageTransitions.scaleFade,
} as const;