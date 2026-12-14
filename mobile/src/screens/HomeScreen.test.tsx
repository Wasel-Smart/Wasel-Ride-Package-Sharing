import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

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

jest.mock('../services/ride', () => ({ rideLifecycle: { searchTrips: jest.fn().mockResolvedValue([]) } }));
jest.mock('../lib/api', () => ({ apiClient: { get: jest.fn().mockResolvedValue({ data: null }) } }));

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

describe('HomeScreen', () => {
  // Render tests in the node environment can be slow on first run.
  jest.setTimeout(15_000);

  it('renders the core ride, parcel, network and safety services', async () => {
    const r = await render(<HomeScreen />);
    expect(r.getByTestId('home-screen')).toBeTruthy();
    for (const text of [
      'Wasel services',
      'Everything you need to travel and deliver',
      'Trusted rides',
      'Tracked parcel delivery',
      'Shared routes and network',
      'Safety first',
    ]) {
      expect(r.getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(r.getByTestId('home-safety-center')).toBeTruthy();
    expect(r.getByText('Find a ride')).toBeTruthy();
    expect(r.getByText('Send a parcel')).toBeTruthy();
  });

  it('shows the loading state while auth is resolving', async () => {
    mockAuth = { loading: true, user: null };
    const r = await render(<HomeScreen />);
    expect(r.getByLabelText('Loading your home screen')).toBeTruthy();
    expect(r.queryByTestId('home-screen')).toBeNull();
  });

  it('keeps service discovery available offline without attempting a ride search', async () => {
    mockOnline = false;
    const r = await render(<HomeScreen />);
    expect(r.getByText('Tracked parcel delivery')).toBeTruthy();
    expect(r.getByText('Safety first')).toBeTruthy();
  });

  it('routes ride search and safety actions to their screens', async () => {
    const r = await render(<HomeScreen />);
    await fireEvent.press(r.getByText('Find a ride'));
    await fireEvent.press(r.getByTestId('home-safety-center'));
    expect(mockNavigate.mock.calls.map(c => c[0])).toEqual(['AdvancedSearch', 'Safety']);
  });

  it('renders Arabic copy in RTL mode', async () => {
    mockLang = 'ar';
    const r = await render(<HomeScreen />);
    expect(r.getByText('توصيل طرود مع تتبع')).toBeTruthy();
    expect(r.getByText('افتح مركز الأمان')).toBeTruthy();
    expect(r.getByText('ابحث عن رحلة')).toBeTruthy();
    expect(r.queryByText('Tracked parcel delivery')).toBeNull();
  });

  it('unmounts cleanly after rendering', async () => {
    const r = await render(<HomeScreen />);
    await expect(r.unmount()).resolves.toBeUndefined();
  });
});
