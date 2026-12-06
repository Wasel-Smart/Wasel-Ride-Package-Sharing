import React, { useCallback, useEffect, useRef, useState } from 'react';
import { InteractionManager, Platform, NativeModules } from 'react-native';
import * as Sentry from '@sentry/react-native';

const { Performance } = NativeModules;

/**
 * Wasel Performance Monitoring
 * Tracks app startup, navigation, render performance, and bundle metrics
 */

// ═══════════════════════════════════════════════════════════════════════════════
// METRICS COLLECTION
// ═══════════════════════════════════════════════════════════════════════════════

interface PerformanceMetrics {
  appStartup: number;
  firstContentfulPaint: number;
  timeToInteractive: number;
  navigationLatency: Map<string, number>;
  renderTimes: Map<string, number[]>;
  bundleSizes: Map<string, number>;
  memoryUsage: number;
  frameDrops: number;
}

const metrics: PerformanceMetrics = {
  appStartup: 0,
  firstContentfulPaint: 0,
  timeToInteractive: 0,
  navigationLatency: new Map(),
  renderTimes: new Map(),
  bundleSizes: new Map(),
  memoryUsage: 0,
  frameDrops: 0,
};

const appStartTime = Date.now();
let firstPaintTime = 0;
let interactiveTime = 0;

// ═══════════════════════════════════════════════════════════════════════════════
// PUBLIC API
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Mark app startup complete
 */
export function markAppStartup() {
  const now = Date.now();
  metrics.appStartup = now - appStartTime;
  reportMetric('app_startup', metrics.appStartup);
}

/**
 * Mark first contentful paint
 */
export function markFirstPaint() {
  if (firstPaintTime === 0) {
    firstPaintTime = Date.now();
    metrics.firstContentfulPaint = firstPaintTime - appStartTime;
    reportMetric('first_contentful_paint', metrics.firstContentfulPaint);
  }
}

/**
 * Mark time to interactive
 */
export function markInteractive() {
  if (interactiveTime === 0) {
    interactiveTime = Date.now();
    metrics.timeToInteractive = interactiveTime - appStartTime;
    reportMetric('time_to_interactive', metrics.timeToInteractive);
  }
}

/**
 * Track navigation latency
 */
export function trackNavigation(from: string, to: string, startTime: number) {
  const latency = Date.now() - startTime;
  const key = `${from}->${to}`;
  metrics.navigationLatency.set(key, latency);
  reportMetric('navigation_latency', latency, { from, to });
}

/**
 * Track component render time
 */
export function trackRender(componentName: string, renderTime: number) {
  const existing = metrics.renderTimes.get(componentName) || [];
  existing.push(renderTime);
  if (existing.length > 100) existing.shift(); // Keep last 100 renders
  metrics.renderTimes.set(componentName, existing);

  const avg = existing.reduce((a, b) => a + b, 0) / existing.length;
  if (avg > 16.67) { // 60fps budget
    reportMetric('slow_render', avg, { component: componentName });
  }
}

/**
 * Get current metrics snapshot
 */
export function getMetrics(): PerformanceMetrics {
  return { ...metrics };
}

/**
 * Clear metrics
 */
export function clearMetrics() {
  metrics.appStartup = 0;
  metrics.firstContentfulPaint = 0;
  metrics.timeToInteractive = 0;
  metrics.navigationLatency.clear();
  metrics.renderTimes.clear();
  metrics.bundleSizes.clear();
  metrics.memoryUsage = 0;
  metrics.frameDrops = 0;
  firstPaintTime = 0;
  interactiveTime = 0;
}

/**
 * Report metric to Sentry and console
 */
function reportMetric(name: string, value: number, tags?: Record<string, string>) {
  if (__DEV__) {
    console.log(`[Perf] ${name}: ${value.toFixed(2)}ms`, tags || '');
  }

  try {
    Sentry.addBreadcrumb({
      category: 'perf',
      message: `wasel.${name}`,
      data: { value, unit: 'millisecond', ...tags },
    });
  } catch {
    // Sentry not initialized
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// PERFORMANCE HOOKS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * useRenderPerformance — Track render performance of a component
 */
export function useRenderPerformance(componentName: string) {
  const renderStart = useRef<number>(0);
  const mountTime = useRef<number>(Date.now());

  useEffect(() => {
    renderStart.current = Date.now();
    return () => {
      const renderTime = Date.now() - renderStart.current;
      trackRender(componentName, renderTime);
    };
  });

  // Track mount time
  useEffect(() => {
    return () => {
      const totalMountTime = Date.now() - mountTime.current;
      reportMetric('component_unmount', totalMountTime, { component: componentName });
    };
  }, [componentName]);

  return {
    markRenderStart: () => { renderStart.current = Date.now(); },
    markRenderEnd: () => {
      const renderTime = Date.now() - renderStart.current;
      trackRender(componentName, renderTime);
    },
  };
}

/**
 * useNavigationPerformance — Track navigation performance
 */
export function useNavigationPerformance() {
  const navigationStart = useRef<number>(0);

  const startNavigation = useCallback((from: string, to: string) => {
    navigationStart.current = Date.now();
    return () => trackNavigation(from, to, navigationStart.current);
  }, []);

  return { startNavigation };
}

/**
 * useInteractionPerformance — Track interaction responsiveness
 */
export function useInteractionPerformance() {
  const trackInteraction = useCallback((interactionName: string, callback: () => void) => {
    const start = Date.now();
    InteractionManager.runAfterInteractions(() => {
      callback();
      const latency = Date.now() - start;
      reportMetric('interaction_latency', latency, { interaction: interactionName });
    });
  }, []);

  return { trackInteraction };
}

// ═══════════════════════════════════════════════════════════════════════════════
// BUNDLE SIZE TRACKING
// ═══════════════════════════════════════════════════════════════════════════════

const BUNDLE_SIZE_THRESHOLDS = {
  initial: 200 * 1024, // 200KB
  lazy: 100 * 1024,    // 100KB
  total: 1024 * 1024,  // 1MB
};

export function trackBundleSize(bundleName: string, size: number) {
  metrics.bundleSizes.set(bundleName, size);

  if (bundleName === 'initial' && size > BUNDLE_SIZE_THRESHOLDS.initial) {
    reportMetric('bundle_size_exceeded', size, { bundle: bundleName, threshold: String(BUNDLE_SIZE_THRESHOLDS.initial) });
  }
}

/**
 * Get bundle size report
 */
export function getBundleReport(): Array<{ name: string; size: number; gzipped?: number }> {
  const report: Array<{ name: string; size: number; gzipped?: number }> = [];

  for (const [name, size] of metrics.bundleSizes.entries()) {
    report.push({ name, size });
  }

  return report.sort((a, b) => b.size - a.size);
}

// ═══════════════════════════════════════════════════════════════════════════════
// MEMORY MONITORING
// ═══════════════════════════════════════════════════════════════════════════════

let memoryCheckInterval: NodeJS.Timeout | null = null;

export function startMemoryMonitoring(intervalMs = 30000) {
  if (memoryCheckInterval) return;

  memoryCheckInterval = setInterval(() => {
    if (Performance && Performance.memory) {
      const memInfo = Performance.memory;
      metrics.memoryUsage = memInfo.usedJSHeapSize;
      reportMetric('memory_usage', memInfo.usedJSHeapSize, {
        total: memInfo.totalJSHeapSize,
        limit: memInfo.jsHeapSizeLimit,
      });
    }
  }, intervalMs);
}

export function stopMemoryMonitoring() {
  if (memoryCheckInterval) {
    clearInterval(memoryCheckInterval);
    memoryCheckInterval = null;
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// FRAME DROP DETECTION
// ════════════════════════════════════════════════════════════════════════════════

let frameCount = 0;
let lastFrameTime = Date.now();
let frameDropCheckInterval: NodeJS.Timeout | null = null;

export function startFrameDropDetection() {
  if (frameDropCheckInterval) return;

  frameDropCheckInterval = setInterval(() => {
    const now = Date.now();
    const elapsed = now - lastFrameTime;
    const expectedFrames = elapsed / 16.67;
    const dropped = Math.max(0, expectedFrames - frameCount);

    if (dropped > 0) {
      metrics.frameDrops += dropped;
      reportMetric('frame_drops', dropped);
    }

    frameCount = 0;
    lastFrameTime = now;
  }, 1000);
}

export function stopFrameDropDetection() {
  if (frameDropCheckInterval) {
    clearInterval(frameDropCheckInterval);
    frameDropCheckInterval = null;
  }
}

export function recordFrame() {
  frameCount++;
}

// ═══════════════════════════════════════════════════════════════════════════════
// PERFORMANCE PROVIDER (for app root)
// ════════════════════════════════════════════════════════════════════════════════

interface PerformanceProviderProps {
  children: React.ReactNode;
  enableMemoryMonitoring?: boolean;
  enableFrameDropDetection?: boolean;
}

export const PerformanceProvider = ({
  children,
  enableMemoryMonitoring = true,
  enableFrameDropDetection = true,
}: PerformanceProviderProps) => {
  useEffect(() => {
    // Mark startup phases
    markAppStartup();

    // Schedule interactive mark after first render
    InteractionManager.runAfterInteractions(() => {
      markInteractive();
    });

    // Start monitoring
    if (enableMemoryMonitoring) startMemoryMonitoring();
    if (enableFrameDropDetection) startFrameDropDetection();

    // Record frames
    const frameId = requestAnimationFrame(function recordFrameLoop() {
      recordFrame();
      requestAnimationFrame(recordFrameLoop);
    });

    return () => {
      cancelAnimationFrame(frameId);
      stopMemoryMonitoring();
      stopFrameDropDetection();
    };
  }, []);

  return <>{children}</>;
};

// ═══════════════════════════════════════════════════════════════════════════════
// WEB VITALS (for web compatibility)
// ════════════════════════════════════════════════════════════════════════════════

export function reportWebVitals(metric: {
  name: string;
  value: number;
  rating: 'good' | 'needs-improvement' | 'poor';
  delta: number;
  id: string;
}) {
  if (__DEV__) {
    console.log(`[Web Vitals] ${metric.name}: ${metric.value.toFixed(2)} (${metric.rating})`);
  }

  try {
    Sentry.addBreadcrumb({
      category: 'web_vitals',
      message: `web_vitals.${metric.name}`,
      data: { value: metric.value, rating: metric.rating },
    });
  } catch {
    // Sentry not initialized
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// EXPORTS
// ═══════════════════════════════════════════════════════════════════════════════

export const performance = {
  markAppStartup,
  markFirstPaint,
  markInteractive,
  trackNavigation,
  trackRender,
  trackBundleSize,
  getMetrics,
  clearMetrics,
  getBundleReport,
  startMemoryMonitoring,
  stopMemoryMonitoring,
  startFrameDropDetection,
  stopFrameDropDetection,
  reportWebVitals,
};

export default performance;