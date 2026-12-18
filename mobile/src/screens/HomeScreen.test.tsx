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
jest.mock(
  '../contexts/LanguageContext',
  () => {
    const { t } = require('../utils/i18n');
    return {
      useLanguage: () => ({
        isRTL: mockLang === 'ar',
        language: mockLang,
        setLanguage: jest.fn(),
        t: (key: string, params?: Record<string, string | number>) => t(key, mockLang, params),
      }),
    };
  },
  { virtual: true },
);

const mockSearchTrips = jest.fn().mockResolvedValue([]);
jest.mock('../services/ride', () => ({
  rideLifecycle: { searchTrips: (...args: unknown[]) => mockSearchTrips(...args) },
}));
jest.mock('../lib/api', () => ({ apiClient: { get: jest.fn().mockResolvedValue({ data: null }) } }));

const mockData = {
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
  mockSearchTrips.mockResolvedValue([]);
});

describe('HomeScreen', () => {
  jest.setTimeout(15_000);

  it('renders the simplified home screen and its primary actions', async () => {
    const r = await render(<HomeScreen />);
    expect(r.getByTestId('home-screen')).toBeTruthy();
    expect(r.getByLabelText('Search for a destination')).toBeTruthy();
    expect(r.getByLabelText('Send a parcel')).toBeTruthy();
    expect(r.getByLabelText('Find a bus')).toBeTruthy();
    expect(r.queryByLabelText('Offer a ride')).toBeNull();
    expect(r.getByTestId('home-safety-center')).toBeTruthy();
  });

  it('shows the loading state while auth is resolving', async () => {
    mockAuth = { loading: true, user: null };
    const r = await render(<HomeScreen />);
    expect(r.getByLabelText('Loading your home screen')).toBeTruthy();
    expect(r.queryByTestId('home-screen')).toBeNull();
  });

  it('keeps essential search and safety actions available offline', async () => {
    mockOnline = false;
    const r = await render(<HomeScreen />);
    expect(r.getByLabelText('Search for a destination')).toBeTruthy();
    expect(r.getByTestId('home-safety-center')).toBeTruthy();
    expect(mockSearchTrips).not.toHaveBeenCalled();
  });

  it('routes search, parcel, bus, notifications and safety actions', async () => {
    const r = await render(<HomeScreen />);
    await fireEvent.press(r.getByLabelText('Search for a destination'));
    await fireEvent.press(r.getByLabelText('Send a parcel'));
    await fireEvent.press(r.getByLabelText('Find a bus'));
    await fireEvent.press(r.getByLabelText('Notifications'));
    await fireEvent.press(r.getByTestId('home-safety-center'));
    expect(mockNavigate.mock.calls.map(call => call[0])).toEqual([
      'AdvancedSearch',
      'Packages',
      'BusTab',
      'Notifications',
      'Safety',
    ]);
  });

  it('renders the simplified Arabic interface with RTL language labels', async () => {
    mockLang = 'ar';
    const r = await render(<HomeScreen />);
    expect(r.getByLabelText('ابحث عن وجهة')).toBeTruthy();
    expect(r.getByLabelText('أرسل طرد')).toBeTruthy();
    expect(r.getByLabelText('ابحث عن حافلة')).toBeTruthy();
    expect(r.getByText('افتح مركز الأمان')).toBeTruthy();
    expect(r.queryByLabelText('Search for a destination')).toBeNull();
  });

  it('unmounts cleanly after rendering', async () => {
    const r = await render(<HomeScreen />);
    expect(() => r.unmount()).not.toThrow();
  });
});
