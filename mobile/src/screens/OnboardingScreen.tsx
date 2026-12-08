import React, { useCallback, useMemo, useState } from 'react';
import { Dimensions, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { WaselButton, WaselInput } from '../components/ui/WaselComponents';
import { SlideUpView, StaggeredItem, FadeInView } from '../animations';
import { colors, radii, spacing, typography } from '../theme';
import { WaselLogo } from '../components/neon/WaselLogo';
import { useLanguage } from '../contexts/LanguageContext';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const PAGE_MARGIN = 28;

interface OnboardingScreenProps {
  onDone: () => void;
}

const SLIDES = [
  {
    id: 'movement',
    illustration: require('../../assets/images/dashboard-hero-reference.png'),
    eyebrow: 'ONBOARDING.EYEBROW',
    title: 'ONBOARDING.TITLE_MOVEMENT',
    subtitle: 'ONBOARDING.SUBTITLE_MOVEMENT',
    accent: 'ONBOARDING.ACCENT_MOVEMENT',
    primaryColor: colors.cyan,
    secondaryColor: colors.teal,
  },
  {
    id: 'trust',
    illustration: require('../../assets/images/dashboard-corridor-reference.png'),
    eyebrow: 'ONBOARDING.EYEBROW',
    title: 'ONBOARDING.TITLE_TRUST',
    subtitle: 'ONBOARDING.SUBTITLE_TRUST',
    accent: 'ONBOARDING.ACCENT_TRUST',
    primaryColor: colors.green,
    secondaryColor: colors.cyan,
  },
  {
    id: 'connection',
    illustration: require('../../assets/images/dashboard-network-reference.png'),
    eyebrow: 'ONBOARDING.EYEBROW',
    title: 'ONBOARDING.TITLE_CONNECTION',
    subtitle: 'ONBOARDING.SUBTITLE_CONNECTION',
    accent: 'ONBOARDING.ACCENT_CONNECTION',
    primaryColor: colors.orange,
    secondaryColor: colors.gold,
  },
];

const OnboardingScreen = React.memo(function OnboardingScreen({ onDone }: OnboardingScreenProps) {
  const { t, isRTL } = useLanguage();
  const [currentSlide, setCurrentSlide] = useState(0);
  const [isLastSlide, setIsLastSlide] = useState(false);

  const slide = SLIDES[currentSlide];
  const nextSlide = useCallback(() => {
    if (currentSlide < SLIDES.length - 1) {
      setCurrentSlide(currentSlide + 1);
    } else {
      onDone();
    }
  }, [currentSlide, onDone]);

  const skipOnboarding = useCallback(() => {
    onDone();
  }, [onDone]);

  // Update isLastSlide when currentSlide changes
  React.useEffect(() => {
    setIsLastSlide(currentSlide === SLIDES.length - 1);
  }, [currentSlide]);

  const styles = useMemo(() => makeStyles(isRTL), [isRTL]);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        horizontal={true}
        pagingEnabled={true}
        onMomentumScrollEnd={(e: { nativeEvent: { contentOffset: { x: number } } }) => {
          const page = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
          setCurrentSlide(page);
        }}
        scrollEventThrottle={16}
        testID="onboarding-scroll"
      >
        {SLIDES.map((slideData, index) => (
          <View key={slideData.id} style={styles.slide}>
            <StaggeredItem index={0} baseDelay={index * 100} stepDelay={0}>
              <View style={styles.topBar}>
                <WaselLogo testID={`onboarding-logo-${index}`} />
                {!isLastSlide && (
                  <Pressable
                    accessibilityLabel={t('onboarding.skip')}
                    onPress={skipOnboarding}
                    hitSlop={touch.hitSlop}
                    testID="onboarding-skip"
                  >
                    <Text style={styles.skipText}>{t('onboarding.skip')}</Text>
                  </Pressable>
                )}
              </View>
            </StaggeredItem>

            <StaggeredItem index={1} baseDelay={200} stepDelay={0}>
              <View style={styles.illustrationWrapper}>
                <Image
                  source={slideData.illustration}
                  style={styles.illustration}
                  resizeMode="contain"
                  accessibilityLabel={t(`onboarding.illustrationAlt.${slideData.id}`)}
                />
              </View>
            </StaggeredItem>

            <StaggeredItem index={2} baseDelay={300} stepDelay={0}>
              <View style={styles.copyWrapper}>
                <Text style={styles.eyebrow}>{t(slideData.eyebrow)}</Text>
                <Text style={styles.title}>{t(slideData.title)}</Text>
                <Text style={styles.accent}>{t(slideData.accent)}</Text>
                <Text style={styles.subtitle}>{t(slideData.subtitle)}</Text>
              </View>
            </StaggeredItem>

            <StaggeredItem index={3} baseDelay={400} stepDelay={0}>
              <View style={styles.indicatorWrapper}>
                {SLIDES.map((_, i) => (
                  <View
                    key={i}
                    style={[
                      styles.indicator,
                      i === currentSlide && styles.indicatorActive,
                      {
                        backgroundColor: i === currentSlide ? slideData.primaryColor : colors.line,
                      },
                    ]}
                  />
                ))}
              </View>
            </StaggeredItem>

            <StaggeredItem index={4} baseDelay={500} stepDelay={0}>
              <View style={styles.ctaWrapper}>
                <WaselButton
                  variant={isLastSlide ? 'primary' : 'secondary'}
                  fullWidth
                  onPress={nextSlide}
                  testID="onboarding-next"
                  style={styles.ctaButton}
                >
                  {isLastSlide ? t('onboarding.getStarted') : t('onboarding.next')}
                </WaselButton>
                {!isLastSlide && (
                  <Text onPress={skipOnboarding} style={styles.skipLink}>
                    {t('onboarding.skipForNow')}
                  </Text>
                )}
              </View>
            </StaggeredItem>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
});

OnboardingScreen.displayName = 'OnboardingScreen';

import { touch } from '../../../packages/shared/src/design-tokens';

function makeStyles(isRTL: boolean) {
  return StyleSheet.create({
    container: {
      backgroundColor: colors.bg,
      flex: 1,
    },
    scrollContent: {
      flexGrow: 1,
    },
    slide: {
      alignItems: 'center',
      flex: 1,
      paddingBottom: spacing.xxl,
      width: SCREEN_WIDTH,
    },
    topBar: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginHorizontal: PAGE_MARGIN,
      marginTop: spacing.lg,
      width: '100%',
    },
    skipText: {
      color: colors.textMuted,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
    },
    illustrationWrapper: {
      alignItems: 'center',
      height: 300,
      justifyContent: 'center',
      marginTop: spacing.xl,
      width: '100%',
    },
    illustration: {
      height: 280,
      maxWidth: SCREEN_WIDTH - PAGE_MARGIN * 2,
      width: 280,
    },
    copyWrapper: {
      alignItems: isRTL ? 'flex-end' : 'flex-start',
      marginHorizontal: PAGE_MARGIN,
      marginTop: spacing.xl,
      width: '100%',
    },
    eyebrow: {
      color: colors.cyan,
      fontSize: typography.overline.fontSize,
      fontWeight: typography.weights.semibold,
      letterSpacing: typography.letterSpacing.wide,
      lineHeight: typography.overline.lineHeight,
      marginBottom: spacing.xs,
      textTransform: 'uppercase',
    },
    title: {
      color: colors.textPrimary,
      fontSize: typography.h2.fontSize,
      fontWeight: typography.h2.fontWeight,
      letterSpacing: typography.h2.letterSpacing,
      lineHeight: typography.h2.lineHeight,
      marginBottom: spacing.sm,
      maxWidth: '90%',
    },
    accent: {
      color: colors.primary,
      fontSize: typography.h1.fontSize,
      fontWeight: typography.h1.fontWeight,
      letterSpacing: typography.h1.letterSpacing,
      lineHeight: typography.h1.lineHeight,
      marginBottom: spacing.md,
    },
    subtitle: {
      color: colors.textSecondary,
      fontSize: typography.body.fontSize,
      fontWeight: typography.body.fontWeight,
      lineHeight: typography.body.lineHeight,
      maxWidth: '90%',
    },
    indicatorWrapper: {
      flexDirection: 'row',
      gap: spacing.xs,
      marginTop: spacing.xl,
    },
    indicator: {
      borderRadius: radii.pill,
      height: 6,
      width: 6,
    },
    indicatorActive: {
      width: 24,
    },
    ctaWrapper: {
      alignItems: 'center',
      marginHorizontal: PAGE_MARGIN,
      marginTop: spacing.xxl,
      width: '100%',
    },
    ctaButton: { width: '100%' },
    skipLink: {
      color: colors.textMuted,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
      marginTop: spacing.md,
    },
  });
}

export default OnboardingScreen;