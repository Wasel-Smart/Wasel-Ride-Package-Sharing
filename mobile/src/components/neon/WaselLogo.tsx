import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { neon, useRefScale, type Px } from '../../styles/neon';

/**
 * Wasel logo lockup for the dashboard header: two "W" cups (blue + green) around
 * an orange map pin, followed by the lowercase wordmark.
 *
 * Code-drawn approximation of the comp's mark. Swap the `mark` View for the
 * official logo asset when it is added to `mobile/assets`.
 * The lockup never mirrors in RTL (brand marks are direction-neutral).
 */
export const WaselLogo = React.memo(function WaselLogo({ testID }: { testID?: string }) {
  const px = useRefScale();
  const styles = useMemo(() => makeStyles(px), [px]);

  return (
    <View accessible accessibilityLabel="Wasel" accessibilityRole="image" style={styles.row} testID={testID}>
      <View style={styles.mark}>
        <View style={[styles.cup, styles.cupLeft]} />
        <View style={[styles.cup, styles.cupRight]} />
        <View style={styles.pinTip} />
        <View style={styles.pinHead}>
          <View style={styles.pinDot} />
        </View>
      </View>
      <Text allowFontScaling={false} style={styles.word}>
        wasel
      </Text>
    </View>
  );
});

function makeStyles(px: Px) {
  const stroke = px(11);
  return StyleSheet.create({
    row: {
      alignItems: 'center',
      direction: 'ltr',
      flexDirection: 'row',
      gap: px(10),
    },
    mark: {
      height: px(67),
      width: px(96),
    },
    cup: {
      borderBottomLeftRadius: px(24),
      borderBottomRightRadius: px(24),
      borderTopWidth: 0,
      borderWidth: stroke,
      height: px(48),
      position: 'absolute',
      top: px(16),
      width: px(46),
    },
    cupLeft: {
      borderColor: neon.blue,
      left: 0,
    },
    cupRight: {
      borderColor: neon.green,
      left: px(50),
    },
    pinHead: {
      alignItems: 'center',
      backgroundColor: neon.orange,
      borderRadius: px(18),
      height: px(36),
      justifyContent: 'center',
      left: px(30),
      position: 'absolute',
      shadowColor: neon.orange,
      shadowOffset: { height: 0, width: 0 },
      shadowOpacity: 0.8,
      shadowRadius: 8,
      top: 0,
      width: px(36),
    },
    pinDot: {
      backgroundColor: neon.white,
      borderRadius: px(7),
      height: px(14),
      width: px(14),
    },
    pinTip: {
      borderLeftColor: 'transparent',
      borderLeftWidth: px(8),
      borderRightColor: 'transparent',
      borderRightWidth: px(8),
      borderTopColor: neon.orange,
      borderTopWidth: px(14),
      left: px(40),
      position: 'absolute',
      top: px(30),
    },
    word: {
      color: neon.white,
      fontSize: px(54),
      fontWeight: '700',
      letterSpacing: -1,
    },
  });
}

export default WaselLogo;
