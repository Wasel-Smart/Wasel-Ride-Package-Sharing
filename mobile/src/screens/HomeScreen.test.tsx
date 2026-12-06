import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

import HomeScreen from './HomeScreen';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }), { virtual: true });
jest.mock(
  'react-native-safe-area-context',
  () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }),
  { virtual: true },
);

let mockAuth: { user: unknown; loading: boolean } = {
  loading: false,
  user: { email: 'layla.nasser@wasel.jo', user_metadata: { name: 'Layla Nasser' } },
};
jest.mock('../providers/AuthProvider', () => ({ useAuth: () => mockAuth }), { virtual: true });

let mockOnline = true;
jest.mock('../hooks/useOffline', () => ({ useOffline: () => ({ isOnline: mockOnline }) }), { virtual: true });

let mockLang: 'en' | 'ar' = 'en';
const mockSetLanguage = jest.fn();
jest.mock(
  '../contexts/LanguageContext',
  () => {
    const { t } = require('../utils/i18n');
    return {
      useLanguage: () => ({
        isRTL: mockLang === 'ar',
        language: mockLang,
        setLanguage: mockSetLanguage,
        t: (key: string, params?: Record<string, string | number>) => t(key, mockLang, params),
      }),
    };
  },
  { virtual: true },
);

const SAMPLE = {
  corridor: { seatsAvailable: 3, seatsTotal: 4, cargoKg: 120, pricePerSeatJod: 22, highDemand: true },
  metrics: {
    yieldJod: 1058.42,
    yieldDeltaPct: 12,
    yieldSeries: [1, 2, 3, 4],
    pressureLane: { from: 'Amman', to: 'Aqaba', corridors: 2 },
    pressureSeries: [1, 2, 3],
    co2Tons: 12.5,
    co2DeltaPct: 18,
    co2Series: [1, 2, 3],
    unreadNotifications: 3,
  },
  trip: null,
};
const EMPTY = {
  corridor: { seatsAvailable: null, seatsTotal: 4, cargoKg: null, pricePerSeatJod: null, highDemand: false },
  metrics: {
    yieldJod: null,
    yieldDeltaPct: null,
    yieldSeries: null,
    pressureLane: null,
    pressureSeries: null,
    co2Tons: null,
    co2DeltaPct: null,
    co2Series: null,
    unreadNotifications: 0,
  },
  trip: null,
};
let mockData: typeof SAMPLE | typeof EMPTY = SAMPLE;
jest.mock('../features/dashboard/useDashboardData', () => ({ useDashboardData: () => mockData }), { virtual: true });

jest.mock(
  '../components/neon/JordanNetworkMap',
  () => {
    const React = require('react');
    const { View } = require('react-native');
    return { __esModule: true, default: ({ testID }: { testID?: string }) => React.createElement(View, { testID }) };
  },
  { virtual: true },
);

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth = { loading: false, user: { email: 'layla.nasser@wasel.jo', user_metadata: { name: 'Layla Nasser' } } };
  mockOnline = true;
  mockLang = 'en';
  mockData = SAMPLE;
});

describe('HomeScreen (dashboard)', () => {
  it('renders every section with sample data', () => {
    const r = render(<HomeScreen />);
    expect(r.getByTestId('home-screen')).toBeTruthy();
    for (const text of [
      'Mobility Operating System',
      'Corridor capacity exchange for',
      'System Online',
      'Network Yield',
      '1058.42 JOD',
      '+12% vs last week',
      'Pressure Lane',
      'Amman → Aqaba',
      '2 corridors',
      'CO₂ Savings',
      '12.5 t',
      '+18% this month',
      'Seats Available',
      '3/4',
      '120 kg',
      '22 JOD',
      'High demand corridor',
      'System Status',
      'All Systems Operational',
      'LN',
    ]) {
      expect(r.getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(r.getByTestId('dashboard-map')).toBeTruthy();
  });

  it('shows the loading state while auth is resolving', () => {
    mockAuth = { loading: true, user: null };
    const r = render(<HomeScreen />);
    expect(r.getByTestId('home-loading')).toBeTruthy();
    expect(r.queryByTestId('home-screen')).toBeNull();
  });

  it('shows offline copy when the device is offline', () => {
    mockOnline = false;
    const r = render(<HomeScreen />);
    expect(r.getByText('You are offline')).toBeTruthy();
    expect(r.getAllByText('Showing saved data').length).toBeGreaterThan(0);
    expect(r.queryByText('System Online')).toBeNull();
  });

  it('never invents numbers: missing metrics render an em dash', () => {
    mockData = EMPTY;
    const r = render(<HomeScreen />);
    expect(r.getAllByText('—').length).toBeGreaterThanOrEqual(5);
    expect(r.queryByText('1058.42 JOD')).toBeNull();
    expect(r.queryByText('High demand corridor')).toBeNull();
  });

  it('routes the bell, profile and corridor CTA to the right screens', () => {
    const r = render(<HomeScreen />);
    fireEvent.press(r.getByTestId('dashboard-bell'));
    fireEvent.press(r.getByTestId('dashboard-profile'));
    fireEvent.press(r.getByTestId('dashboard-view-corridor'));
    expect(mockNavigate.mock.calls.map(c => c[0])).toEqual(['Notifications', 'Profile', 'AdvancedSearch']);
  });

  it('toggles the language', () => {
    const r = render(<HomeScreen />);
    expect(r.getByText('EN')).toBeTruthy();
    fireEvent.press(r.getByTestId('dashboard-language'));
    expect(mockSetLanguage).toHaveBeenCalledWith('ar');
  });

  it('renders Arabic copy in RTL mode', () => {
    mockLang = 'ar';
    const r = render(<HomeScreen />);
    expect(r.getByText('الأردن.')).toBeTruthy();
    expect(r.getByText('النظام متصل')).toBeTruthy();
    expect(r.getByText('AR')).toBeTruthy();
  });

  it('refreshes the clock on an interval and cleans up on unmount', () => {
    jest.useFakeTimers();
    const r = render(<HomeScreen />);
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(() => r.unmount()).not.toThrow();
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
  });
});
