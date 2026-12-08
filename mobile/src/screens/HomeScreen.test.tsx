import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import HomeScreen from './HomeScreen';
import { rideLifecycle } from '../services/ride';

const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}), { virtual: true });

let mockAuth: { user: unknown; loading: boolean } = {
  loading: false,
  user: { id: 'user-1', email: 'layla.nasser@wasel.jo', user_metadata: { name: 'Layla Nasser' } },
};
jest.mock('../providers/AuthProvider', () => ({ useAuth: () => mockAuth }), { virtual: true });

let mockOnline = true;
jest.mock('../hooks/useOffline', () => ({ useOffline: () => ({ isOnline: mockOnline }) }), { virtual: true });

jest.mock('../services/ride', () => ({
  rideLifecycle: { searchTrips: jest.fn().mockResolvedValue([]) },
}), { virtual: true });

jest.mock('../lib/api', () => ({
  apiClient: { get: jest.fn().mockResolvedValue({ data: { completedSteps: 0, totalSteps: 0 } }) },
}), { virtual: true });

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth = {
    loading: false,
    user: { id: 'user-1', email: 'layla.nasser@wasel.jo', user_metadata: { name: 'Layla Nasser' } },
  };
  mockOnline = true;
});

describe('HomeScreen', () => {
  it('renders the current Arabic-first home experience', async () => {
    const r = render(<HomeScreen />);

    expect(r.getByTestId('home-screen')).toBeTruthy();
    expect(r.getByText('Layla Nasser')).toBeTruthy();
    expect(r.getByText('كل ما تحتاجه للتنقل والتوصيل')).toBeTruthy();
    expect(r.getByText('مشاوير موثوقة')).toBeTruthy();
    expect(r.getByText('توصيل طرود مع تتبع')).toBeTruthy();
    expect(r.getByText('شبكة وخطوط مشتركة')).toBeTruthy();
    expect(r.getByText('الأمان أولاً')).toBeTruthy();
    expect(r.getByTestId('home-safety-center')).toBeTruthy();

    await waitFor(() => expect(r.getByLabelText('مركز الثقة')).toBeTruthy());
    expect(r.queryByText(/undefined%/)).toBeNull();
  });

  it('shows the accessible loading skeleton while authentication resolves', () => {
    mockAuth = { loading: true, user: null };
    const r = render(<HomeScreen />);

    expect(r.getByLabelText('جارٍ تحميل الشاشة الرئيسية')).toBeTruthy();
    expect(r.queryByTestId('home-screen')).toBeNull();
  });

  it('routes search, notifications, trust and safety actions', () => {
    const r = render(<HomeScreen />);

    fireEvent.press(r.getByLabelText('ابحث عن وجهة'));
    fireEvent.press(r.getByLabelText('الإشعارات'));
    fireEvent.press(r.getByLabelText('مركز الثقة'));
    fireEvent.press(r.getByTestId('home-safety-center'));

    expect(mockNavigate.mock.calls.map(call => call[0])).toEqual([
      'AdvancedSearch',
      'Notifications',
      'TrustCenter',
      'Safety',
    ]);
  });

  it('does not request live recommendations while offline', () => {
    mockOnline = false;
    const r = render(<HomeScreen />);
    expect(r.getByTestId('home-screen')).toBeTruthy();
    expect(rideLifecycle.searchTrips).not.toHaveBeenCalled();
  });
});
