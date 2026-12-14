import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import { NeonTabBar } from './NeonTabBar';

jest.mock(
  'react-native-safe-area-context',
  () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }),
  { virtual: true },
);

const ROUTES = [
  { key: 'Home-1', name: 'Home', title: 'Dashboard', testID: 'home-tab' },
  { key: 'Rides-1', name: 'Rides', title: 'Find Ride', testID: 'rides-tab' },
  { key: 'OfferRide-1', name: 'OfferRide', title: 'Offer Ride', testID: 'offer-ride-tab' },
  { key: 'Packages-1', name: 'Packages', title: 'Packages', testID: 'packages-tab' },
  { key: 'More-1', name: 'More', title: 'More', testID: 'more-tab' },
];

async function setup(index = 0, preventDefault = false) {
  const emit = jest.fn(() => ({ defaultPrevented: preventDefault }));
  const navigate = jest.fn();
  const props = {
    descriptors: Object.fromEntries(
      ROUTES.map(r => [r.key, { options: { title: r.title, tabBarButtonTestID: r.testID } }]),
    ),
    insets: { top: 0, bottom: 0, left: 0, right: 0 },
    navigation: { emit, navigate },
    state: { index, routes: ROUTES.map(r => ({ key: r.key, name: r.name })) },
  } as unknown as React.ComponentProps<typeof NeonTabBar>;
  return { emit, navigate, ...(await render(<NeonTabBar {...props} />)) };
}

describe('NeonTabBar', () => {
  it('renders the five reference tabs with localised titles', async () => {
    const r = await setup();
    for (const route of ROUTES) expect(r.getByText(route.title)).toBeTruthy();
  });

  it('marks only the focused tab as selected', async () => {
    const r = await setup(2);
    expect(r.getByTestId('offer-ride-tab').props.accessibilityState).toEqual({ selected: true });
    expect(r.getByTestId('home-tab').props.accessibilityState).toEqual({ selected: false });
  });

  it('keeps e2e test ids on every tab', async () => {
    const r = await setup();
    for (const id of ['home-tab', 'rides-tab', 'offer-ride-tab', 'packages-tab', 'more-tab']) {
      expect(r.getByTestId(id)).toBeTruthy();
    }
  });

  it('navigates when an unfocused tab is pressed', async () => {
    const r = await setup(0);
    await fireEvent.press(r.getByTestId('more-tab'));
    expect(r.navigate).toHaveBeenCalledWith('More', undefined);
  });

  it('does not navigate when the focused tab is pressed or the event is prevented', async () => {
    const focused = await setup(0);
    await fireEvent.press(focused.getByTestId('home-tab'));
    expect(focused.navigate).not.toHaveBeenCalled();

    const prevented = await setup(0, true);
    await fireEvent.press(prevented.getByTestId('rides-tab'));
    expect(prevented.navigate).not.toHaveBeenCalled();
  });
});
