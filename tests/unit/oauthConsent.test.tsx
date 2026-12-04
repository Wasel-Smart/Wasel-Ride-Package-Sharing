import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  getUser: vi.fn(),
  getAuthorizationDetails: vi.fn(),
  approveAuthorization: vi.fn(),
  denyAuthorization: vi.fn(),
}));

vi.mock('react-router', () => ({
  useNavigate: () => mocks.navigate,
  useSearchParams: () => [new URLSearchParams(window.location.search)],
}));

vi.mock('@/contexts/LanguageContext', () => ({
  useLanguage: () => ({ language: 'en' }),
}));

vi.mock('@/utils/supabase/client', () => ({
  supabase: {
    auth: {
      getUser: mocks.getUser,
      oauth: {
        getAuthorizationDetails: mocks.getAuthorizationDetails,
        approveAuthorization: mocks.approveAuthorization,
        denyAuthorization: mocks.denyAuthorization,
      },
    },
  },
}));

import OAuthConsent from '@/pages/OAuthConsent';

function setAuthorizationQuery(query: string) {
  window.history.replaceState({}, '', `/oauth/consent${query}`);
}

describe('OAuthConsent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAuthorizationQuery('');
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
    mocks.getAuthorizationDetails.mockResolvedValue({
      data: {
        authorization_id: 'authorization-1',
        client: { name: 'Waseljo' },
        redirect_uri: 'https://waseljo.example/callback',
        scope: 'openid email profile',
      },
      error: null,
    });
  });

  it('rejects a missing authorization_id', async () => {
    render(<OAuthConsent />);

    expect((await screen.findByRole('alert')).textContent).toContain(
      'No authorization request was provided.',
    );
    expect(mocks.getAuthorizationDetails).not.toHaveBeenCalled();
  });

  it('redirects unauthenticated users to Wasel sign-in and preserves the request', async () => {
    setAuthorizationQuery('?authorization_id=authorization-1');
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });

    render(<OAuthConsent />);

    await waitFor(() => {
      expect(mocks.navigate).toHaveBeenCalledWith(
        expect.stringContaining('/app/auth?returnTo='),
        { replace: true },
      );
    });
    expect(String(mocks.navigate.mock.calls[0]?.[0])).toContain(
      encodeURIComponent('/oauth/consent?authorization_id=authorization-1'),
    );
  });

  it('shows a sign-in handoff state while preserving an unauthenticated authorization request', async () => {
    setAuthorizationQuery('?authorization_id=authorization-1');
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });

    render(<OAuthConsent />);

    expect((await screen.findByRole('status')).textContent).toContain(
      'Redirecting you to sign in…',
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(mocks.navigate).toHaveBeenCalledWith(
      expect.stringContaining(encodeURIComponent('/oauth/consent?authorization_id=authorization-1')),
      { replace: true },
    );
  });

  it('shows the registered client and requested scopes to the signed-in user', async () => {
    setAuthorizationQuery('?authorization_id=authorization-1');

    render(<OAuthConsent />);

    expect(await screen.findByRole('heading', { name: 'Authorize this application?' })).toBeDefined();
    expect(screen.getByText('Waseljo')).toBeDefined();
    expect(screen.getByText('https://waseljo.example/callback')).toBeDefined();
    expect(screen.getByText('Confirm your Wasel account identity')).toBeDefined();
    expect(screen.getByText('View your email address')).toBeDefined();
    expect(screen.getByText('View your basic profile information')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Approve access' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('button', { name: 'Deny' }).hasAttribute('disabled')).toBe(false);
    expect(mocks.getAuthorizationDetails).toHaveBeenCalledWith('authorization-1');
  });

  it('rejects an approval redirect that does not match the registered callback', async () => {
    setAuthorizationQuery('?authorization_id=authorization-1');
    mocks.approveAuthorization.mockResolvedValue({
      data: { redirect_url: 'https://attacker.example/callback?code=forged&state=nonce' },
      error: null,
    });

    render(<OAuthConsent />);
    await screen.findByRole('heading', { name: 'Authorize this application?' });
    fireEvent.click(screen.getByRole('button', { name: 'Approve access' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'The identity service returned an invalid callback address.',
    );
    expect(mocks.approveAuthorization).toHaveBeenCalledWith('authorization-1');
    expect(screen.getByRole('button', { name: 'Approve access' }).hasAttribute('disabled')).toBe(false);
  });

  it('surfaces a failed denial response and keeps the request on screen', async () => {
    setAuthorizationQuery('?authorization_id=authorization-1');
    mocks.denyAuthorization.mockResolvedValue({
      data: null,
      error: new Error('OAuth denial failed'),
    });

    render(<OAuthConsent />);
    await screen.findByRole('heading', { name: 'Authorize this application?' });
    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'We could not process your decision.',
    );
    expect(mocks.denyAuthorization).toHaveBeenCalledWith('authorization-1');
    expect(screen.getByRole('button', { name: 'Deny' }).hasAttribute('disabled')).toBe(false);
  });

  it('does not display or approve details when Supabase rejects the request', async () => {
    setAuthorizationQuery('?authorization_id=expired');
    mocks.getAuthorizationDetails.mockResolvedValue({
      data: null,
      error: new Error('expired authorization'),
    });

    render(<OAuthConsent />);

    expect((await screen.findByRole('alert')).textContent).toContain(
      'We could not verify this authorization request.',
    );
    expect(screen.queryByRole('button', { name: 'Approve access' })).toBeNull();
  });
});
