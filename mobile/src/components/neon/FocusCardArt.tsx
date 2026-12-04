import React, { useMemo } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { useRefScale } from '../../styles/neon';

const FOCUS_ART = require('../../../assets/images/dashboard-corridor-reference.png');

export const FOCUS_ART_WIDTH = 460;
export const FOCUS_ART_HEIGHT = 292;

/** Reference road scene, with the live route, availability, and price layered above it. */
export const FocusCardArt = React.memo(function FocusCardArt({ fill = '#0A2252' }: { fill?: string }) {
  const px = useRefScale();
  const styles = useMemo(
    () => StyleSheet.create({
      box: {
        bottom: 0,
        height: px(FOCUS_ART_HEIGHT),
        overflow: 'hidden',
        position: 'absolute',
        right: 0,
        top: 0,
        width: px(FOCUS_ART_WIDTH),
      },
      image: {
        height: '100%',
        position: 'absolute',
        width: '100%',
      },
      fade: {
        backgroundColor: fill,
        height: '100%',
        position: 'absolute',
        top: 0,
      },
    }),
    [fill, px],
  );

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.box}
    >
      <Image resizeMode="stretch" source={FOCUS_ART} style={styles.image} />
      {Array.from({ length: 7 }, (_, index) => (
        <View
          key={`fade-${index}`}
          style={[
            styles.fade,
            {
              left: px(index * 36),
              opacity: Math.max(0, 1 - index / 7),
              width: px(36),
            },
          ]}
        />
      ))}
    </View>
  );
});

export default FocusCardArt;
