import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import { DashboardHeader, DashboardHero, StatusStrip, SystemStatusBar } from './DashboardChrome';
import { FocusCorridorCard, MetricCard } from './DashboardCards';
import { WaselLogo } from './WaselLogo';
import { FocusCardArt } from './FocusCardArt';

const dump = (r: ReturnType<typeof render>) => JSON.stringify(r.toJSON());

describe('WaselLogo / FocusCardArt', () => {
  it('renders the wordmark with an accessible label', () => {
    const r = render(<WaselLogo />);
    expect(r.getByLabelText('Wasel')).toBeTruthy();
    expect(r.getByText('wasel')).toBeTruthy();
  });

  it('renders decorative art hidden from accessibility', () => {
    expect(() => render(<FocusCardArt />)).not.toThrow();
  });
});

describe('DashboardHeader', () => {
  const base = {
    initials: 'LN',
    notificationsLabel: 'Notifications',
    onNotifications: jest.fn(),
    onProfile: jest.fn(),
    profileLabel: 'Open profile',
  };

  it('shows initials and the unread badge', () => {
    const r = render(<DashboardHeader {...base} unread={3} />);
    expect(r.getByText('LN')).toBeTruthy();
    expect(r.getByText('3')).toBeTruthy();
  });

  it('caps the badge at 9+ and hides it at zero', () => {
    expect(render(<DashboardHeader {...base} unread={12} />).getByText('9+')).toBeTruthy();
    expect(render(<DashboardHeader {...base} unread={0} />).queryByText('0')).toBeNull();
  });

  it('fires bell and profile handlers', () => {
    const onNotifications = jest.fn();
    const onProfile = jest.fn();
    const r = render(
      <DashboardHeader {...base} onNotifications={onNotifications} onProfile={onProfile} unread={1} />,
    );
    fireEvent.press(r.getByTestId('dashboard-bell'));
    fireEvent.press(r.getByTestId('dashboard-profile'));
    expect(onNotifications).toHaveBeenCalledTimes(1);
    expect(onProfile).toHaveBeenCalledTimes(1);
  });
});

describe('DashboardHero', () => {
  const props = {
    accent: 'Jordan.',
    eyebrow: 'Mobility Operating System',
    lead: 'Corridor capacity exchange for',
    subtitle: 'Map-first.',
  };

  it('renders copy; Latin accent is split per letter for the gradient', () => {
    const r = render(<DashboardHero {...props} isRTL={false} />);
    expect(r.getByText('Mobility Operating System')).toBeTruthy();
    expect(r.getByText('Corridor capacity exchange for')).toBeTruthy();
    expect(dump(r)).toContain('"J"');
  });

  it('keeps Arabic accent as one text node (no per-letter split)', () => {
    const r = render(<DashboardHero {...props} accent={'الأردن.'} isRTL />);
    expect(r.getByText('الأردن.')).toBeTruthy();
  });
});

describe('StatusStrip', () => {
  const props = {
    clock: '12:29 AM',
    detail: 'All systems operational',
    languageCode: 'EN',
    languageLabel: 'Switch language',
    onToggleLanguage: jest.fn(),
    online: true,
    title: 'System Online',
    updatedLabel: 'Updated',
  };

  it('shows online state, clock and language code', () => {
    const r = render(<StatusStrip {...props} />);
    expect(r.getByText('System Online')).toBeTruthy();
    expect(r.getByText('12:29 AM')).toBeTruthy();
    expect(r.getByText('EN')).toBeTruthy();
  });

  it('shows the offline copy when offline', () => {
    const r = render(<StatusStrip {...props} online={false} title="You are offline" detail="Showing saved data" />);
    expect(r.getByText('You are offline')).toBeTruthy();
    expect(r.getByText('Showing saved data')).toBeTruthy();
  });

  it('toggles language on press', () => {
    const onToggleLanguage = jest.fn();
    const r = render(<StatusStrip {...props} onToggleLanguage={onToggleLanguage} />);
    fireEvent.press(r.getByTestId('dashboard-language'));
    expect(onToggleLanguage).toHaveBeenCalledTimes(1);
  });
});

describe('MetricCard', () => {
  it('renders value, positive delta and an accessible summary', () => {
    const r = render(
      <MetricCard
        deltaPct={12}
        deltaSuffix="vs last week"
        icon="car-sport"
        label="Network Yield"
        series={[1, 2, 3, 4]}
        tone="blue"
        value="1058.42 JOD"
      />,
    );
    expect(r.getByText('1058.42 JOD')).toBeTruthy();
    expect(r.getByText('+12% vs last week')).toBeTruthy();
    expect(r.getByLabelText('Network Yield, 1058.42 JOD, +12% vs last week')).toBeTruthy();
  });

  it('renders negative deltas without a plus sign', () => {
    const r = render(
      <MetricCard deltaPct={-4} deltaSuffix="this month" icon="leaf" label="CO2" series={null} tone="green" value="9 t" />,
    );
    expect(r.getByText('-4% this month')).toBeTruthy();
  });

  it('renders the plain detail line and tolerates missing series', () => {
    const r = render(
      <MetricCard detail="2 corridors" icon="cube" label="Pressure Lane" series={null} tone="orange" value="—" />,
    );
    expect(r.getByText('2 corridors')).toBeTruthy();
    expect(r.getByText('—')).toBeTruthy();
  });
});

describe('FocusCorridorCard', () => {
  const props = {
    cargoLabel: 'Cargo Available',
    cargoValue: '120 kg',
    ctaLabel: 'View Corridor Details',
    fromCity: 'Amman',
    highDemand: true,
    highDemandLabel: 'High demand corridor',
    onPressCorridor: jest.fn(),
    priceLabel: 'Per Seat',
    priceValue: '22 JOD',
    seatsLabel: 'Seats Available',
    seatsValue: '3/4',
    tag: 'Focus',
    toCity: 'Aqaba',
  };

  it('renders corridor stats and the high-demand pill', () => {
    const r = render(<FocusCorridorCard {...props} />);
    for (const text of ['Amman', 'Aqaba', '3/4', '120 kg', '22 JOD', 'High demand corridor', 'Focus']) {
      expect(r.getByText(text)).toBeTruthy();
    }
  });

  it('hides the pill when demand is not high', () => {
    expect(render(<FocusCorridorCard {...props} highDemand={false} />).queryByText('High demand corridor')).toBeNull();
  });

  it('opens corridor details from the CTA', () => {
    const onPressCorridor = jest.fn();
    const r = render(<FocusCorridorCard {...props} onPressCorridor={onPressCorridor} />);
    fireEvent.press(r.getByTestId('dashboard-view-corridor'));
    expect(onPressCorridor).toHaveBeenCalledTimes(1);
  });
});

describe('SystemStatusBar', () => {
  const props = {
    clock: '12:29 AM',
    co2Label: 'CO₂ Saved',
    co2Value: '12.5 t',
    liveLabel: 'Live',
    online: true,
    statusDetail: 'All Systems Operational',
    statusTitle: 'System Status',
  };

  it('renders status, CO2 and live clock', () => {
    const r = render(<SystemStatusBar {...props} />);
    for (const text of ['System Status', 'All Systems Operational', '12.5 t', 'Live', '12:29 AM']) {
      expect(r.getByText(text)).toBeTruthy();
    }
  });

  it('renders offline without crashing', () => {
    expect(() => render(<SystemStatusBar {...props} online={false} />)).not.toThrow();
  });
});
