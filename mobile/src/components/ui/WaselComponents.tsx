import React, { forwardRef, useMemo } from 'react';
import { ActivityIndicator, Image, StyleProp, StyleSheet, Text, TextInput, TextStyle, View, ViewStyle } from 'react-native';

import { colors, radii, shadows, spacing, typography, touch } from '../../theme';

/**
 * WaselCard — Brand-compliant card component
 * Uses glassmorphism with cyan border glow per BRAND_BOOK.md
 */
export interface WaselCardProps {
  children?: React.ReactNode;
  variant?: 'default' | 'solid' | 'elevated' | 'brand';
  padding?: keyof typeof spacing;
  radius?: keyof typeof radii;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  onPress?: () => void;
  accent?: string;
}

export const WaselCard = forwardRef<React.ComponentRef<typeof View>, WaselCardProps>(
  (
    {
      children,
      variant = 'default',
      padding = 'md',
      radius = 'lg',
      style,
      testID,
      onPress,
      accent,
    },
    ref,
  ) => {
    const styles = useMemo(() => makeStyles(variant, padding, radius, accent), [variant, padding, radius, accent]);

    const Component = onPress ? View : View;

    return (
      <Component
        ref={ref}
        testID={testID}
        style={[styles.card, style]}
        accessibilityRole={onPress ? 'button' : undefined}
        onPress={onPress}
      >
        {children}
      </Component>
    );
  },
);

WaselCard.displayName = 'WaselCard';

function makeStyles(variant: NonNullable<WaselCardProps['variant']>, padding: keyof typeof spacing, radius: keyof typeof radii, accent?: string) {
  const variants = {
    default: {
      backgroundColor: colors.surface,
      borderColor: accent ?? colors.line,
      borderWidth: 1.5,
    },
    solid: {
      backgroundColor: colors.surfaceElevated,
      borderColor: accent ?? colors.line,
      borderWidth: 1,
    },
    elevated: {
      backgroundColor: colors.surfaceElevated,
      borderWidth: 0,
      ...shadows.lift,
    },
    brand: {
      backgroundColor: colors.primaryMuted,
      borderColor: accent ?? colors.primary,
      borderWidth: 2,
    },
  };

  return StyleSheet.create({
    card: {
      borderRadius: radii[radius],
      padding: spacing[padding],
      ...variants[variant],
    },
  });
}

/**
 * WaselButton — Brand-compliant button hierarchy per BRAND_BOOK.md
 */
export interface WaselButtonProps {
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'ghost' | 'gold' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
  disabled?: boolean;
  loading?: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const WaselButton = forwardRef<React.ComponentRef<typeof View>, WaselButtonProps>(
  (
    {
      children,
      variant = 'primary',
      size = 'md',
      fullWidth = false,
      disabled = false,
      loading = false,
      onPress,
      style,
      textStyle,
      testID,
      leftIcon,
      rightIcon,
    },
    ref,
  ) => {
    const styles = useMemo(() => makeButtonStyles(variant, size), [variant, size]);

    const isInteractive = !disabled && !loading && onPress;

    return (
      <View
        ref={ref}
        testID={testID}
        style={[
          styles.container,
          fullWidth && styles.fullWidth,
          disabled && styles.disabled,
          style,
        ]}
        accessibilityRole="button"
        accessibilityState={{ disabled: disabled || loading }}
        onPress={isInteractive ? onPress : undefined}
      >
        {loading ? (
          <ActivityIndicator color={styles.spinnerColor} size={size === 'sm' ? 'small' : 'large'} />
        ) : (
          <>
            {leftIcon && <View style={styles.iconLeft}>{leftIcon}</View>}
            <Text
              style={[
                styles.text,
                textStyle,
                disabled && styles.textDisabled,
              ]}
            >
              {children}
            </Text>
            {rightIcon && <View style={styles.iconRight}>{rightIcon}</View>}
          </>
        )}
      </View>
    );
  },
);

WaselButton.displayName = 'WaselButton';


function makeButtonStyles(variant: NonNullable<WaselButtonProps['variant']>, size: NonNullable<WaselButtonProps['size']>) {
  const sizeMap = {
    sm: { paddingV: spacing.sm, paddingH: spacing.md, fontSize: typography.caption.fontSize, radius: radii.md, iconSize: 18 },
    md: { paddingV: spacing.md, paddingH: spacing.lg, fontSize: typography.button.fontSize, radius: radii.lg, iconSize: 22 },
    lg: { paddingV: spacing.lg, paddingH: spacing.xl, fontSize: typography.h4.fontSize, radius: radii.xl, iconSize: 26 },
  };

  const s = sizeMap[size];

  const variantStyles = {
    primary: {
      backgroundColor: colors.primary,
      textColor: colors.onPrimary,
      borderColor: 'transparent',
      spinnerColor: colors.onPrimary,
    },
    secondary: {
      backgroundColor: colors.primarySoft,
      textColor: colors.primary,
      borderColor: colors.lineInput,
      spinnerColor: colors.primary,
    },
    ghost: {
      backgroundColor: 'transparent',
      textColor: colors.primary,
      borderColor: 'transparent',
      spinnerColor: colors.primary,
    },
    gold: {
      backgroundColor: colors.gold,
      textColor: colors.onOrange,
      borderColor: 'transparent',
      spinnerColor: colors.onOrange,
    },
    danger: {
      backgroundColor: colors.error,
      textColor: '#FFFFFF',
      borderColor: 'transparent',
      spinnerColor: '#FFFFFF',
    },
  };

  const v = variantStyles[variant];

  return StyleSheet.create({
    container: {
      alignItems: 'center',
      backgroundColor: v.backgroundColor,
      borderColor: v.borderColor,
      borderRadius: s.radius,
      borderWidth: v.borderColor === 'transparent' ? 0 : 1.5,
      flexDirection: 'row',
      justifyContent: 'center',
      paddingHorizontal: s.paddingH,
      paddingVertical: s.paddingV,
      gap: spacing.sm,
    },
    fullWidth: { width: '100%' },
    disabled: { opacity: 0.5 },
    text: {
      color: v.textColor,
      fontSize: s.fontSize,
      fontWeight: typography.button.fontWeight,
      letterSpacing: typography.button.letterSpacing,
      lineHeight: typography.button.lineHeight,
      textAlign: 'center',
    },
    textDisabled: { opacity: 0.7 },
    iconLeft: { marginRight: spacing.xs },
    iconRight: { marginLeft: spacing.xs },
  });
}

/**
 * WaselInput — Brand-compliant input field per BRAND_BOOK.md
 */
export interface WaselInputProps {
  label?: string;
  placeholder?: string;
  value: string;
  onChangeText: (text: string) => void;
  error?: string;
  helperText?: string;
  secureTextEntry?: boolean;
  keyboardType?: 'default' | 'email-address' | 'phone-pad' | 'numeric' | 'decimal-pad';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
  testID?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  onFocus?: () => void;
  onBlur?: () => void;
  autoCompleteType?: string;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
}

export const WaselInput = forwardRef<React.ComponentRef<typeof View>, WaselInputProps>(
  (
    {
      label,
      placeholder,
      value,
      onChangeText,
      error,
      helperText,
      secureTextEntry = false,
      keyboardType = 'default',
      disabled = false,
      style,
      inputStyle,
      testID,
      leftIcon,
      rightIcon,
      onFocus,
      onBlur,
      autoCompleteType,
      autoCapitalize = 'none',
    },
    ref,
  ) => {
    const [focused, setFocused] = React.useState(false);
    const styles = useMemo(() => makeInputStyles(error, focused, disabled), [error, focused, disabled]);

    return (
      <View ref={ref} testID={testID} style={[styles.container, style]}>
        {label && <Text style={styles.label}>{label}</Text>}
        <View style={styles.inputWrapper}>
          {leftIcon && <View style={styles.iconLeft}>{leftIcon}</View>}
          <TextInput
            accessibilityLabel={label}
            accessibilityInvalid={!!error}
            autoCapitalize={autoCapitalize}
            autoCompleteType={autoCompleteType}
            autoCorrect={false}
            blurOnSubmit={false}
            disabled={disabled}
            keyboardType={keyboardType}
            onBlur={() => { setFocused(false); onBlur?.(); }}
            onChangeText={onChangeText}
            onFocus={() => { setFocused(true); onFocus?.(); }}
            placeholder={placeholder}
            placeholderTextColor={colors.textMuted}
            secureTextEntry={secureTextEntry}
            style={[styles.input, inputStyle]}
            value={value}
          />
          {rightIcon && <View style={styles.iconRight}>{rightIcon}</View>}
        </View>
        {error && <Text style={styles.errorText}>{error}</Text>}
        {!error && helperText && <Text style={styles.helperText}>{helperText}</Text>}
      </View>
    );
  },
);

WaselInput.displayName = 'WaselInput';


function makeInputStyles(error: string | undefined, focused: boolean, disabled: boolean) {
  const borderColor = error
    ? colors.error
    : focused
      ? colors.lineInput
      : disabled
        ? colors.line
        : colors.line;

  return StyleSheet.create({
    container: { gap: spacing.xs },
    label: {
      color: colors.textSecondary,
      fontSize: typography.label.fontSize,
      fontWeight: typography.label.fontWeight,
      lineHeight: typography.label.lineHeight,
    },
    inputWrapper: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor,
      borderRadius: radii.lg,
      borderWidth: focused || error ? 2 : 1.5,
      flexDirection: 'row',
      paddingHorizontal: spacing.md,
    },
    input: {
      color: colors.textPrimary,
      flex: 1,
      fontSize: typography.body.fontSize,
      fontWeight: typography.body.fontWeight,
      height: 48,
      lineHeight: typography.body.lineHeight,
      paddingVertical: 0,
    },
    iconLeft: { marginRight: spacing.sm, opacity: 0.7 },
    iconRight: { marginLeft: spacing.sm, opacity: 0.7 },
    errorText: {
      color: colors.error,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
    },
    helperText: {
      color: colors.textMuted,
      fontSize: typography.caption.fontSize,
      fontWeight: typography.caption.fontWeight,
    },
  });
}

/**
 * WaselAvatar — Brand-compliant avatar with initials fallback
 */
export interface WaselAvatarProps {
  source?: { uri: string } | number;
  initials?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const WaselAvatar = forwardRef<React.ComponentRef<typeof View>, WaselAvatarProps>(
  ({ source, initials = 'W', size = 'md', style, testID }, ref) => {
    const styles = useMemo(() => makeAvatarStyles(size), [size]);

    const sizeMap = { xs: 28, sm: 40, md: 48, lg: 64, xl: 80 };
    const fontSizeMap = { xs: 10, sm: 14, md: 18, lg: 24, xl: 30 };

    return (
      <View ref={ref} testID={testID} style={[styles.avatar, style]}>
        {source ? (
          <Image source={source} style={[styles.image, { width: sizeMap[size], height: sizeMap[size] }]} />
        ) : (
          <Text
            style={[
              styles.initials,
              { fontSize: fontSizeMap[size], width: sizeMap[size], height: sizeMap[size] },
            ]}
          >
            {initials.toUpperCase().slice(0, 2)}
          </Text>
        )}
      </View>
    );
  },
);

WaselAvatar.displayName = 'WaselAvatar';


function makeAvatarStyles(size: NonNullable<WaselAvatarProps['size']>) {
  const sizeMap = { xs: 28, sm: 40, md: 48, lg: 64, xl: 80 };

  return StyleSheet.create({
    avatar: {
      alignItems: 'center',
      backgroundColor: colors.primary,
      borderRadius: sizeMap[size] / 2,
      justifyContent: 'center',
      overflow: 'hidden',
      width: sizeMap[size],
      height: sizeMap[size],
      ...shadows.card,
    },
    image: { borderRadius: sizeMap[size] / 2 },
    initials: {
      color: colors.onPrimary,
      fontSize: 18,
      fontWeight: '700',
      lineHeight: sizeMap[size],
      textAlign: 'center',
    },
  });
}

/**
 * WaselBadge — Status/label badge per BRAND_BOOK.md
 */
export interface WaselBadgeProps {
  children: React.ReactNode;
  variant?: 'default' | 'success' | 'warning' | 'error' | 'info' | 'primary';
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
}

export const WaselBadge = ({ children, variant = 'default', size = 'md', style, textStyle, testID }: WaselBadgeProps) => {
  const styles = useMemo(() => makeBadgeStyles(variant, size), [variant, size]);

  return (
    <View testID={testID} style={[styles.badge, style]}>
      <Text style={[styles.text, textStyle]}>{children}</Text>
    </View>
  );
};

function makeBadgeStyles(variant: NonNullable<WaselBadgeProps['variant']>, size: NonNullable<WaselBadgeProps['size']>) {
  const variantColors = {
    default: { bg: colors.surfaceMuted, text: colors.textSecondary, border: colors.line },
    success: { bg: colors.success + '20', text: colors.success, border: colors.borderGreen },
    warning: { bg: colors.warning + '20', text: colors.warning, border: colors.borderOrange },
    error: { bg: colors.error + '20', text: colors.error, border: colors.borderRed },
    info: { bg: colors.info + '20', text: colors.info, border: colors.borderCyan },
    primary: { bg: colors.primarySoft, text: colors.primary, border: colors.lineInput },
  };

  const sizeMap = {
    sm: { paddingH: spacing.sm, paddingV: spacing.xs, fontSize: typography.overline.fontSize, radius: radii.sm },
    md: { paddingH: spacing.md, paddingV: spacing.xs, fontSize: typography.caption.fontSize, radius: radii.md },
  };

  const v = variantColors[variant];
  const s = sizeMap[size];

  return StyleSheet.create({
    badge: {
      alignItems: 'center',
      backgroundColor: v.bg,
      borderColor: v.border,
      borderRadius: s.radius,
      borderWidth: 1,
      justifyContent: 'center',
      paddingHorizontal: s.paddingH,
      paddingVertical: s.paddingV,
    },
    text: {
      color: v.text,
      fontSize: s.fontSize,
      fontWeight: '600',
      lineHeight: s.fontSize * 1.4,
    },
  });
}

/**
 * WaselChip — Interactive chip for filters/tags
 */
export interface WaselChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  variant?: 'default' | 'primary';
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const WaselChip = ({ label, selected = false, onPress, variant = 'default', style, testID }: WaselChipProps) => {
  const styles = useMemo(() => makeChipStyles(selected, variant), [selected, variant]);

  return (
    <View
      testID={testID}
      style={[styles.chip, style]}
      accessibilityRole={onPress ? 'button' : undefined}
      onPress={onPress}
    >
      <Text style={styles.text}>{label}</Text>
    </View>
  );
};

function makeChipStyles(selected: boolean, variant: WaselChipProps['variant']) {
  const base = {
    alignItems: 'center',
    borderRadius: radii.pill,
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  };

  if (selected) {
    return StyleSheet.create({
      chip: {
        ...base,
        backgroundColor: variant === 'primary' ? colors.primary : colors.primarySoft,
        borderWidth: 0,
      },
      text: {
        color: variant === 'primary' ? colors.onPrimary : colors.primary,
        fontSize: typography.caption.fontSize,
        fontWeight: '600',
      },
    });
  }

  return StyleSheet.create({
    chip: {
      ...base,
      backgroundColor: colors.surface,
      borderColor: colors.line,
      borderWidth: 1,
    },
    text: {
      color: colors.textSecondary,
      fontSize: typography.caption.fontSize,
      fontWeight: '500',
    },
  });
}