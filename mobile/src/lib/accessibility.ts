import { AccessibilityInfo, Platform, ScaledSize } from 'react-native';
import { useEffect, useState } from 'react';

import { colors, typography, touch } from '../theme';

// ═══════════════════════════════════════════════════════════════════════════════
// ACCESSIBILITY STATE HOOKS
// ═══════════════════════════════════════════════════════════════════════════════

export function useReducedMotion(): boolean {
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => listener.remove();
  }, []);

  return reduceMotion;
}

export function useScreenReader(): boolean {
  const [screenReader, setScreenReader] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isScreenReaderEnabled().then(setScreenReader);
    const listener = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader);
    return () => listener.remove();
  }, []);

  return screenReader;
}

export function useBoldText(): boolean {
  const [boldText, setBoldText] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isBoldTextEnabled().then(setBoldText);
    const listener = AccessibilityInfo.addEventListener('boldTextChanged', setBoldText);
    return () => listener.remove();
  }, []);

  return boldText;
}

export function useHighContrast(): boolean {
  const [highContrast, setHighContrast] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isHighContrastEnabled().then(setHighContrast);
    const listener = AccessibilityInfo.addEventListener('highContrastChanged', setHighContrast);
    return () => listener.remove();
  }, []);

  return highContrast;
}

export function useFontScale(): number {
  const [fontScale, setFontScale] = useState(1);

  useEffect(() => {
    AccessibilityInfo.getRecommendedTimeoutMs(1000).then((ms: number) => {
      // Font scale is approximately timeout / 1000
      setFontScale(Math.max(0.8, Math.min(2.0, ms / 1000)));
    });
  }, []);

  return fontScale;
}

/**
 * Combined accessibility preferences hook
 */
export function useAccessibility() {
  const reduceMotion = useReducedMotion();
  const screenReader = useScreenReader();
  const boldText = useBoldText();
  const highContrast = useHighContrast();
  const fontScale = useFontScale();

  return {
    reduceMotion,
    screenReader,
    boldText,
    highContrast,
    fontScale,
    // Derived preferences
    prefersLargeText: fontScale > 1.3,
    prefersHighContrast: highContrast,
    prefersReducedMotion: reduceMotion,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// ACCESSIBILITY UTILITIES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Generate accessible props for interactive elements
 */
export function getAccessibleProps({
  label,
  hint,
  role = 'button',
  state,
  disabled = false,
  selected = false,
}: {
  label: string;
  hint?: string;
  role?: 'button' | 'link' | 'header' | 'text' | 'image' | 'adjustable';
  state?: {
    disabled?: boolean;
    selected?: boolean;
    checked?: boolean;
    busy?: boolean;
    expanded?: boolean;
  };
  disabled?: boolean;
  selected?: boolean;
}) {
  return {
    accessible: true,
    accessibilityLabel: label,
    accessibilityHint: hint,
    accessibilityRole: role,
    accessibilityState: {
      disabled: disabled || state?.disabled || false,
      selected: selected || state?.selected || false,
      checked: state?.checked,
      busy: state?.busy,
      expanded: state?.expanded,
    },
    ...(disabled && { accessibilityActions: [] }),
  };
}

/**
 * Generate props for live regions (announcements)
 */
export function getLiveRegionProps(politeness: 'polite' | 'assertive' = 'polite') {
  return {
    accessibilityLiveRegion: politeness,
    accessibilityViewIsModal: false,
  };
}

/**
 * Announce message to screen readers
 */
export function announceForAccessibility(message: string, politeness: 'polite' | 'assertive' = 'polite') {
  if (Platform.OS === 'ios') {
    AccessibilityInfo.announceForAccessibility(message);
  } else {
    // Android uses live regions; we'd need a dedicated component
    console.log(`[A11y Announce] ${politeness}: ${message}`);
  }
}

/**
 * Check if color combination meets WCAG contrast
 */
export function checkContrast(
  foreground: string,
  background: string,
  isLargeText = false,
): { ratio: number; passes: { AA: boolean; AAA: boolean; AAlarge: boolean; AAAlarge: boolean } } {
  function getLuminance(hex: string): number {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;

    const linear = [r, g, b].map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  }

  const fgLum = getLuminance(foreground);
  const bgLum = getLuminance(background);
  const ratio = (Math.max(fgLum, bgLum) + 0.05) / (Math.min(fgLum, bgLum) + 0.05);

  const AA = isLargeText ? 3 : 4.5;
  const AAA = isLargeText ? 4.5 : 7;

  return {
    ratio: Math.round(ratio * 100) / 100,
    passes: {
      AA: ratio >= AA,
      AAA: ratio >= AAA,
      AAlarge: ratio >= 3,
      AAAlarge: ratio >= 4.5,
    },
  };
}

/**
 * Get accessible color for text on background
 */
export function getAccessibleTextColor(background: string): string {
  const onDark = checkContrast(colors.textPrimary, background);
  const onLight = checkContrast(colors.bg, background);

  if (onDark.passes.AA) return colors.textPrimary;
  if (onLight.passes.AA) return colors.bg;
  return colors.textPrimary; // fallback
}

// ═══════════════════════════════════════════════════════════════════════════════
// FOCUS MANAGEMENT
// ═══════════════════════════════════════════════════════════════════════════════

let focusStack: Array<{ ref: React.RefObject<any>; label: string }> = [];

export function pushFocus(ref: React.RefObject<any>, label: string) {
  focusStack.push({ ref, label });
}

export function popFocus(): { ref: React.RefObject<any>; label: string } | null {
  return focusStack.pop() || null;
}

export function restoreFocus() {
  const previous = focusStack.pop();
  if (previous?.ref?.current) {
    previous.ref.current.focus?.();
    announceForAccessibility(`Returned to ${previous.label}`);
  }
}

export function clearFocusStack() {
  focusStack = [];
}

// ═══════════════════════════════════════════════════════════════════════════════
// TOUCH TARGET VALIDATION
// ═══════════════════════════════════════════════════════════════════════════════

export function validateTouchTarget(
  width: number,
  height: number,
): { valid: boolean; minSize: number; actualSize: { width: number; height: number } } {
  const minSize = touch.minTarget;
  return {
    valid: width >= minSize && height >= minSize,
    minSize,
    actualSize: { width, height },
  };
}

export function getHitSlopForSize(width: number, height: number): { top: number; right: number; bottom: number; left: number } {
  const minSize = touch.minTarget;
  const vertical = Math.max(0, (minSize - height) / 2) + touch.hitSlop.top;
  const horizontal = Math.max(0, (minSize - width) / 2) + touch.hitSlop.left;

  return {
    top: vertical,
    right: horizontal,
    bottom: vertical,
    left: horizontal,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// SEMANTIC HTML/ROLE MAPPING
// ═══════════════════════════════════════════════════════════════════════════════

export const AccessibilityRoles = {
  // Navigation
  navigation: 'navigation',
  menu: 'menu',
  menubar: 'menubar',
  menuitem: 'menuitem',
  tab: 'tab',
  tablist: 'tablist',
  tabpanel: 'tabpanel',

  // Buttons & Inputs
  button: 'button',
  link: 'link',
  checkbox: 'checkbox',
  radio: 'radio',
  switch: 'switch',
  slider: 'adjustable',
  searchbox: 'search',
  textbox: 'textbox',
  combobox: 'combobox',
  listbox: 'listbox',
  option: 'option',

  // Structure
  header: 'header',
  banner: 'banner',
  main: 'main',
  contentinfo: 'contentinfo',
  complementary: 'complementary',
  region: 'region',
  section: 'region',
  article: 'article',
  aside: 'complementary',
  form: 'form',
  search: 'search',

  // Content
  heading: 'header',
  paragraph: 'text',
  list: 'list',
  listitem: 'listitem',
  image: 'image',
  figure: 'image',
  figcaption: 'text',
  table: 'table',
  grid: 'grid',
  row: 'row',
  cell: 'cell',
  columnheader: 'header',
  rowheader: 'header',

  // Status
  alert: 'alert',
  status: 'status',
  timer: 'timer',
  progressbar: 'progressbar',
  tooltip: 'tooltip',
  dialog: 'dialog',
  alertdialog: 'alertdialog',
} as const;

// ═══════════════════════════════════════════════════════════════════════════════
// ACCESSIBILITY AUDIT HELPER
// ═══════════════════════════════════════════════════════════════════════════════

interface AuditResult {
  component: string;
  issue: string;
  severity: 'error' | 'warning' | 'info';
  wcag: string;
  fix: string;
}

export function auditComponent(
  componentName: string,
  props: Record<string, any>,
  children?: React.ReactNode,
): AuditResult[] {
  const results: AuditResult[] = [];

  // Check for accessibility label on interactive elements
  const interactiveRoles = ['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem'];
  if (interactiveRoles.includes(props.accessibilityRole || '')) {
    if (!props.accessibilityLabel) {
      results.push({
        component: componentName,
        issue: 'Interactive element missing accessibilityLabel',
        severity: 'error',
        wcag: 'WCAG 2.1 - 4.1.2 Name, Role, Value (Level A)',
        fix: 'Add accessibilityLabel prop describing the element\'s purpose',
      });
    }
  }

  // Check touch target size
  if (props.style) {
    const style = Array.isArray(props.style) ? props.style : [props.style];
    const merged = style.reduce((acc, s) => ({ ...acc, ...s }), {});
    if (merged.width && merged.height) {
      const { valid } = validateTouchTarget(merged.width, merged.height);
      if (!valid) {
        results.push({
          component: componentName,
          issue: `Touch target ${merged.width}x${merged.height} below minimum 48x48dp`,
          severity: 'error',
          wcag: 'WCAG 2.1 - 2.5.5 Target Size (Level AAA)',
          fix: 'Increase touch target size or add hitSlop',
        });
      }
    }
  }

  // Check for color-only information
  if (props.color && !props.accessibilityLabel) {
    results.push({
      component: componentName,
      issue: 'Color used as only visual indicator',
      severity: 'warning',
      wcag: 'WCAG 2.1 - 1.4.1 Use of Color (Level A)',
      fix: 'Add text label, icon, or pattern in addition to color',
    });
  }

  // Check for missing heading hierarchy
  if (props.accessibilityRole === 'header' && !props.accessibilityLevel) {
    results.push({
      component: componentName,
      issue: 'Heading missing accessibilityLevel',
      severity: 'warning',
      wcag: 'WCAG 2.1 - 1.3.1 Info and Relationships (Level A)',
      fix: 'Add accessibilityLevel (1-6) to indicate heading hierarchy',
    });
  }

  // Check for images without accessibilityLabel
  if (props.accessibilityRole === 'image' && !props.accessibilityLabel) {
    results.push({
      component: componentName,
      issue: 'Image missing accessibilityLabel',
      severity: 'error',
      wcag: 'WCAG 2.1 - 1.1.1 Non-text Content (Level A)',
      fix: 'Add accessibilityLabel describing the image, or accessibilityIgnoresInvertColors if decorative',
    });
  }

  return results;
}

// ═══════════════════════════════════════════════════════════════════════════════
// EXPORTS
// ═══════════════════════════════════════════════════════════════════════════════

export const a11y = {
  useReducedMotion,
  useScreenReader,
  useBoldText,
  useHighContrast,
  useFontScale,
  useAccessibility,
  getAccessibleProps,
  getLiveRegionProps,
  announceForAccessibility,
  checkContrast,
  getAccessibleTextColor,
  pushFocus,
  popFocus,
  restoreFocus,
  clearFocusStack,
  validateTouchTarget,
  getHitSlopForSize,
  auditComponent,
  AccessibilityRoles,
};

export default a11y;