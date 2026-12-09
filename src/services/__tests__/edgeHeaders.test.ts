import { describe, expect, it, vi } from 'vitest';

vi.mock('../core/api-resolver', () => ({ publicAnonKey: 'sb_publishable_test-key' }));

import { createEdgeHeaders, createEdgeHealthHeaders } from '../core/edge-headers';

describe('Edge request headers', () => {
  it('does not send the public project key as a bearer token to normal routes', () => {
    const headers = createEdgeHeaders();

    expect(headers.get('apikey')).toBe('sb_publishable_test-key');
    expect(headers.has('Authorization')).toBe(false);
  });

  it('satisfies the Edge gateway header requirement for the public health route', () => {
    const headers = createEdgeHealthHeaders();

    expect(headers.get('apikey')).toBe('sb_publishable_test-key');
    expect(headers.get('Authorization')).toBe('Bearer sb_publishable_test-key');
  });
});
