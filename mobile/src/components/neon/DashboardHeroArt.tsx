import React, { useMemo } from 'react';
import { Image, StyleSheet } from 'react-native';

import { useRefScale } from '../../styles/neon';

const HERO_ART = require('../../../assets/images/dashboard-hero-reference.png');

/** Reference artwork only; live dashboard copy remains native text above it. */
export const DashboardHeroArt = React.memo(function DashboardHeroArt({ align = 'right' }: { align?: 'left' | 'right' }) {
  const px = useRefScale();
  const styles = useMemo(
    () => StyleSheet.create({
      image: {
        height: px(280),
        position: 'absolute',
        top: px(-8),
        width: px(422),
        ...(align === 'left' ? { left: 0 } : { right: 0 }),
      },
    }),
    [align, px],
  );

  return (
    <Image
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      resizeMode="stretch"
      source={HERO_ART}
      style={styles.image}
    />
  );
});
