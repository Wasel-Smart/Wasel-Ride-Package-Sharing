import React, { useRef, useEffect } from 'react';
import { Animated, Easing, Dimensions, Platform } from 'react-native';

import { motion } from '../../../packages/shared/src/design-tokens';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// ═══════════════════════════════════════════════════════════════════════════════
// ANIMATION HOOKS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * useFadeIn — Fade in animation with spring easing
 */
export function useFadeIn(
  delay = 0,
  duration: number = motion.durations.normal,
  easing = motion.easing.decel,
) {
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const timer = setTimeout(() => {
      Animated.timing(opacity, {
        toValue: 1,
        duration,
        easing,
        useNativeDriver: true,
      }).start();
    }, delay);

    return () => clearTimeout(timer);
  }, [opacity, delay, duration, easing]);

  return opacity;
}

/**
 * useSlideUp — Slide up from bottom animation
 */
export function useSlideUp(
  delay = 0,
  distance = 20,
  duration: number = motion.durations.normal,
  easing = motion.easing.spring,
) {
  const translateY = useRef(new Animated.Value(distance)).current;

  useEffect(() => {
    const timer = setTimeout(() => {
      Animated.timing(translateY, {
        toValue: 0,
        duration,
        easing,
        useNativeDriver: true,
      }).start();
    }, delay);

    return () => clearTimeout(timer);
  }, [translateY, delay, distance, duration, easing]);

  return translateY;
}

/**
 * useSlideDown — Slide down from top animation
 */
export function useSlideDown(
  delay = 0,
  distance = 20,
  duration: number = motion.durations.normal,
  easing = motion.easing.spring,
) {
  const translateY = useRef(new Animated.Value(-distance)).current;

  useEffect(() => {
    const timer = setTimeout(() => {
      Animated.timing(translateY, {
        toValue: 0,
        duration,
        easing,
        useNativeDriver: true,
      }).start();
    }, delay);

    return () => clearTimeout(timer);
  }, [translateY, delay, distance, duration, easing]);

  return translateY;
}

/**
 * useScaleIn — Scale in animation (for modals, cards)
 */
export function useScaleIn(
  delay = 0,
  from = 0.95,
  duration: number = motion.durations.fast,
  easing = motion.easing.spring,
) {
  const scale = useRef(new Animated.Value(from)).current;

  useEffect(() => {
    const timer = setTimeout(() => {
      Animated.timing(scale, {
        toValue: 1,
        duration,
        easing,
        useNativeDriver: true,
      }).start();
    }, delay);

    return () => clearTimeout(timer);
  }, [scale, delay, from, duration, easing]);

  return scale;
}

/**
 * useStagger — Staggered animation for lists
 */
export function useStagger(
  index: number,
  baseDelay = 0,
  stepDelay = 80,
) {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(16)).current;

  useEffect(() => {
    const delay = baseDelay + index * stepDelay;
    const timer = setTimeout(() => {
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: motion.durations.normal,
          easing: motion.easing.decel,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: 0,
          duration: motion.durations.normal,
          easing: motion.easing.spring,
          useNativeDriver: true,
        }),
      ]).start();
    }, delay);

    return () => clearTimeout(timer);
  }, [opacity, translateY, index, baseDelay, stepDelay]);

  return { opacity, translateY };
}

/**
 * usePulse — Pulsing glow animation (for live indicators)
 */
export function usePulse(
  minOpacity = 0.4,
  maxOpacity = 1,
  duration = 1500,
) {
  const opacity = useRef(new Animated.Value(minOpacity)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: maxOpacity,
          duration: duration / 2,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: minOpacity,
          duration: duration / 2,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [opacity, minOpacity, maxOpacity, duration]);

  return opacity;
}

/**
 * useShimmer — Shimmer loading animation for skeletons
 */
export function useShimmer(
  width = SCREEN_WIDTH,
  duration = 1500,
) {
  const translateX = useRef(new Animated.Value(-width * 1.5)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(translateX, {
          toValue: width * 1.5,
          duration,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.timing(translateX, {
          toValue: -width * 1.5,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [translateX, width, duration]);

  return translateX;
}

/**
 * useOrbitSpin — Branded orbit spinner animation
 */
export function useOrbitSpin(
  duration = 1000,
) {
  const rotate = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.timing(rotate, {
        toValue: 1,
        duration,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    anim.start();
    return () => anim.stop();
  }, [rotate, duration]);

  return rotate.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });
}

/**
 * useFloat — Floating animation for decorative elements
 */
export function useFloat(
  amplitude = 10,
  duration = 3000,
) {
  const translateY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(translateY, {
          toValue: -amplitude,
          duration: duration / 2,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: amplitude,
          duration: duration / 2,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [translateY, amplitude, duration]);

  return translateY;
}

// ═══════════════════════════════════════════════════════════════════════════════
// ANIMATED COMPONENTS
// ═══════════════════════════════════════════════════════════════════════════════

interface FadeInViewProps {
  children: React.ReactNode;
  delay?: number;
  duration?: number;
  style?: any;
  testID?: string;
}

export const FadeInView = React.memo(function FadeInView({
  children,
  delay = 0,
  duration,
  style,
  testID,
}: FadeInViewProps) {
  const opacity = useFadeIn(delay, duration);
  return (
    <Animated.View
      testID={testID}
      style={[style, { opacity }]}
    >
      {children}
    </Animated.View>
  );
});

interface SlideUpViewProps {
  children: React.ReactNode;
  delay?: number;
  distance?: number;
  duration?: number;
  style?: any;
  testID?: string;
}

export const SlideUpView = React.memo(function SlideUpView({
  children,
  delay = 0,
  distance = 20,
  duration,
  style,
  testID,
}: SlideUpViewProps) {
  const translateY = useSlideUp(delay, distance, duration);
  return (
    <Animated.View
      testID={testID}
      style={[style, { transform: [{ translateY }] }]}
    >
      {children}
    </Animated.View>
  );
});

interface ScaleInViewProps {
  children: React.ReactNode;
  delay?: number;
  from?: number;
  duration?: number;
  style?: any;
  testID?: string;
}

export const ScaleInView = React.memo(function ScaleInView({
  children,
  delay = 0,
  from = 0.95,
  duration,
  style,
  testID,
}: ScaleInViewProps) {
  const scale = useScaleIn(delay, from, duration);
  return (
    <Animated.View
      testID={testID}
      style={[style, { transform: [{ scale }] }]}
    >
      {children}
    </Animated.View>
  );
});

interface StaggeredItemProps {
  children: React.ReactNode;
  index: number;
  baseDelay?: number;
  stepDelay?: number;
  style?: any;
  testID?: string;
}

export const StaggeredItem = React.memo(function StaggeredItem({
  children,
  index,
  baseDelay = 0,
  stepDelay = 80,
  style,
  testID,
}: StaggeredItemProps) {
  const { opacity, translateY } = useStagger(index, baseDelay, stepDelay);
  return (
    <Animated.View
      testID={testID}
      style={[style, { opacity, transform: [{ translateY }] }]}
    >
      {children}
    </Animated.View>
  );
});

// ═══════════════════════════════════════════════════════════════════════════════
// PAGE TRANSITION PRESETS
// ═══════════════════════════════════════════════════════════════════════════════

export const pageTransitions = {
  // Standard slide from right (iOS default feel)
  slideFromRight: {
    gestureEnabled: true,
    gestureDirection: 'horizontal' as const,
    cardStyleInterpolator: ({ current, next, layouts }: any) => {
      return {
        cardStyle: {
          transform: [
            {
              translateX: current.progress.interpolate({
                inputRange: [0, 1],
                outputRange: [layouts.screen.width, 0],
              }),
            },
          ],
        },
        overlayStyle: {
          opacity: current.progress.interpolate({
            inputRange: [0, 1],
            outputRange: [0, 0.5],
          }),
        },
      };
    },
  },

  // Fade transition for modals
  fade: {
    gestureEnabled: false,
    cardStyleInterpolator: ({ current }: any) => {
      return {
        cardStyle: {
          opacity: current.progress,
        },
      };
    },
  },

  // Scale + fade for bottom sheets
  scaleFade: {
    gestureEnabled: true,
    gestureDirection: 'vertical' as const,
    cardStyleInterpolator: ({ current, layouts }: any) => {
      return {
        cardStyle: {
          transform: [
            {
              translateY: current.progress.interpolate({
                inputRange: [0, 1],
                outputRange: [layouts.screen.height * 0.1, 0],
              }),
            },
            {
              scale: current.progress.interpolate({
                inputRange: [0, 1],
                outputRange: [0.95, 1],
              }),
            },
          ],
        },
        overlayStyle: {
          opacity: current.progress.interpolate({
            inputRange: [0, 1],
            outputRange: [0, 0.5],
          }),
        },
      };
    },
  },

  // Custom Wasel branded transition
  waselBranded: {
    gestureEnabled: true,
    gestureDirection: 'horizontal' as const,
    cardStyleInterpolator: ({ current, next, layouts }: any) => {
      return {
        cardStyle: {
          transform: [
            {
              translateX: current.progress.interpolate({
                inputRange: [0, 1],
                outputRange: [layouts.screen.width, 0],
              }),
            },
            {
              scale: current.progress.interpolate({
                inputRange: [0, 1],
                outputRange: [0.98, 1],
              }),
            },
          ],
        },
        overlayStyle: {
          opacity: current.progress.interpolate({
            inputRange: [0, 1],
            outputRange: [0, 0.4],
          }),
        },
      };
    },
  },
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// MICRO-INTERACTION HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Press-in animation for buttons (scale down slightly)
 */
export function createPressInAnimation(scale = 0.97) {
  return {
    scale,
    duration: motion.durations.instant,
    easing: motion.easing.decel,
    useNativeDriver: true,
  };
}

/**
 * Press-out animation (scale back up with spring)
 */
export function createPressOutAnimation() {
  return {
    scale: 1,
    duration: motion.durations.fast,
    easing: motion.easing.spring,
    useNativeDriver: true,
  };
}

/**
 * Focus ring animation for accessibility
 */
export function createFocusAnimation() {
  return {
    borderWidth: [1, 3],
    borderColor: [colors.line, colors.primary],
    duration: motion.durations.fast,
    easing: motion.easing.decel,
    useNativeDriver: false, // borderColor can't use native driver
  };
}

import { colors } from '../theme';