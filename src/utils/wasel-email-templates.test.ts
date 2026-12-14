import { describe, expect, it } from 'vitest';
import { renderTemplate, wrapEmailTemplate } from './wasel-email-templates';

describe('Wasel welcome email', () => {
  it('renders a readable text alternative without embedded styles', () => {
    const welcome = renderTemplate('welcome', { userName: 'Ali Hassan' });

    expect(welcome.subject).toBe('Welcome to Wasel — Ride. Share. Move.');
    expect(welcome.text).toContain('Hi Ali Hassan');
    expect(welcome.text).toContain('Find Rides');
    expect(welcome.text).not.toContain('font-family');
    expect(welcome.text).not.toContain('<style');
  });

  it('escapes names before embedding them in HTML', () => {
    const welcome = renderTemplate('welcome', { userName: '<Ali & "Team">' });

    expect(welcome.html).toContain('&lt;Ali &amp; &quot;Team&quot;&gt;');
    expect(welcome.html).not.toContain('Hi <Ali');
    expect(welcome.text).toContain('Hi <Ali & "Team">');
  });

  it('escapes dynamic content and attributes across transactional templates', () => {
    const ride = renderTemplate('rideConfirmed', {
      userName: '<img src=x onerror=alert(1)>',
      rideId: 'ride/" onclick="alert(1)',
      driverName: '<b>Driver</b>',
      pickup: 'A & B',
      dropoff: '"quoted"',
      time: 'today',
    });
    expect(ride.html).toContain('Hi &lt;img src=x onerror=alert(1)&gt;');
    expect(ride.html).toContain('Driver:</strong> &lt;b&gt;Driver&lt;/b&gt;');
    expect(ride.html).not.toContain('onclick="alert(1)');

    const receipt = renderTemplate('paymentReceipt', {
      userName: '<b>Customer</b>', amount: '<script>1</script>', currency: 'JOD',
      date: 'today', transactionId: '<svg onload=alert(1)>', method: 'Card & cash',
    });
    expect(receipt.html).toContain('&lt;script&gt;1&lt;/script&gt;');
    expect(receipt.html).toContain('&lt;svg onload=alert(1)&gt;');
    expect(receipt.html).not.toContain('<script>1</script>');

    const wrapped = wrapEmailTemplate('<p>Safe content</p>', {
      title: '<script>title</script>', ctaText: '<img>', ctaUrl: 'https://example.test/?a="b"',
    });
    expect(wrapped).toContain('&lt;script&gt;title&lt;/script&gt;');
    expect(wrapped).toContain('&lt;img&gt;');
    expect(wrapped).toContain('a=&quot;b&quot;');
  });
});
