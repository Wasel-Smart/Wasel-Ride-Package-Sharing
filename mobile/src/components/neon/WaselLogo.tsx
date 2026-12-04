import React, { useMemo } from 'react';
import { Image, StyleSheet } from 'react-native';

import { useRefScale } from '../../styles/neon';

const WASEL_LOGO = require('../../../assets/images/dashboard-logo-reference.png');

/** Exact reference lockup, isolated with a transparent background. */
export const WaselLogo = React.memo(function WaselLogo({ testID }: { testID?: string }) {
  const px = useRefScale();
  const styles = useMemo(
    () => StyleSheet.create({ image: { height: px(71), width: px(246) } }),
    [px],
  );

  return (
    <Image
      accessibilityLabel="Wasel"
      accessibilityRole="image"
      resizeMode="stretch"
      source={WASEL_LOGO}
      style={styles.image}
      testID={testID}
    />
  );
});

export default WaselLogo;
