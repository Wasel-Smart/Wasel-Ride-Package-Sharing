import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { neon, useRefScale, type Px } from '../../styles/neon';

type IconRenderer = (color: string, size: number) => React.ReactElement;

const ICONS: Record<string, [IconRenderer, IconRenderer]> = {
  Home: [
    (c, s) => <Ionicons color={c} name="home-outline" size={s} />,
    (c, s) => <Ionicons color={c} name="home" size={s} />,
  ],
  Rides: [
    (c, s) => <Ionicons color={c} name="car-outline" size={s} />,
    (c, s) => <Ionicons color={c} name="car" size={s} />,
  ],
  OfferRide: [
    (c, s) => <MaterialCommunityIcons color={c} name="steering" size={s} />,
    (c, s) => <MaterialCommunityIcons color={c} name="steering" size={s} />,
  ],
  Packages: [
    (c, s) => <Ionicons color={c} name="cube-outline" size={s} />,
    (c, s) => <Ionicons color={c} name="cube" size={s} />,
  ],
  More: [
    (c, s) => <Ionicons color={c} name="menu" size={s} />,
    (c, s) => <Ionicons color={c} name="menu" size={s} />,
  ],
};

const FALLBACK_ICON: [IconRenderer, IconRenderer] = [
  (c, s) => <Ionicons color={c} name="ellipse-outline" size={s} />,
  (c, s) => <Ionicons color={c} name="ellipse" size={s} />,
];

function makeStyles(px: Px, bottomInset: number) {
  return StyleSheet.create({
    bar: {
      backgroundColor: 'rgba(4, 14, 36, 0.98)',
      borderTopColor: 'rgba(45, 156, 255, 0.25)',
      borderTopWidth: 1,
      flexDirection: 'row',
      paddingBottom: Math.max(bottomInset, px(14)),
      paddingHorizontal: px(12),
      paddingTop: px(0),
    },
    item: {
      alignItems: 'center',
      flex: 1,
      justifyContent: 'center',
      minHeight: px(120),
    },
    pill: {
      alignItems: 'center',
      borderRadius: px(30),
      gap: px(8),
      justifyContent: 'center',
      minHeight: px(104),
      paddingHorizontal: px(14),
      paddingVertical: px(10),
      width: '100%',
    },
    pillActive: {
      backgroundColor: 'rgba(30, 90, 190, 0.28)',
      borderColor: 'rgba(45, 156, 255, 0.45)',
      borderWidth: 1,
    },
    activeLine: {
      backgroundColor: neon.cyan,
      borderRadius: px(2),
      height: px(4),
      position: 'absolute',
      shadowColor: neon.cyan,
      shadowOffset: { height: 0, width: 0 },
      shadowOpacity: 0.95,
      shadowRadius: 8,
      top: 0,
      width: '58%',
    },
    label: {
      color: neon.textSecondary,
      fontSize: Math.max(px(22), 11),
      fontWeight: '500',
      lineHeight: px(30),
    },
    labelActive: {
      color: neon.white,
      fontWeight: '600',
    },
  });
}

/**
 * Bottom navigation: glass pill behind the focused tab with a glowing cyan cap
 * line, matching the dashboard comp. Used as `tabBar` on the Tab navigator.
 * Route `tabBarButtonTestID` and titles are honoured so e2e selectors and
 * localised labels keep working.
 */
export const NeonTabBar = React.memo(function NeonTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const px = useRefScale();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(px, insets.bottom), [px, insets.bottom]);

  // The custom bar replaces the default one, so the old `tabBarHideOnKeyboard`
  // behaviour is re-implemented here (forms on Find Ride / Packages stay usable).
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  if (keyboardVisible) return null;

  return (
    <View accessibilityRole="tablist" style={styles.bar}>
      {state.routes.map((route: { key: string; name: string; params?: object }, index: number) => {
        const descriptor = descriptors[route.key];
        if (!descriptor) return null;
        const { options } = descriptor;
        const focused = state.index === index;
        const label =
          typeof options.tabBarLabel === 'string' ? options.tabBarLabel : (options.title ?? route.name);
        const [outline, filled] = ICONS[route.name] ?? FALLBACK_ICON;
        const iconColor = focused ? neon.blue : neon.textSecondary;

        const onPress = () => {
          const event = navigation.emit({ canPreventDefault: true, target: route.key, type: 'tabPress' });
          if (!focused && !event.defaultPrevented) {
            navigation.navigate(route.name, route.params);
          }
        };
        const onLongPress = () => {
          navigation.emit({ target: route.key, type: 'tabLongPress' });
        };

        return (
          <Pressable
            key={route.key}
            accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            onLongPress={onLongPress}
            onPress={onPress}
            style={styles.item}
            testID={options.tabBarButtonTestID}
          >
            {focused ? <View pointerEvents="none" style={styles.activeLine} /> : null}
            <View style={[styles.pill, focused ? styles.pillActive : null]}>
              {(focused ? filled : outline)(iconColor, px(54))}
              <Text numberOfLines={1} style={[styles.label, focused ? styles.labelActive : null]}>
                {label}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
});

export default NeonTabBar;
