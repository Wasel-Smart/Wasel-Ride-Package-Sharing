import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { buildAllowedOrigins, isVercelPreviewUrl, resolveAllowedOrigin } from '../make-server-0b1f4071/_shared/request-security.ts';

Deno.test('only this project\'s Vercel deployments count as preview URLs', () => {
  assert(isVercelPreviewUrl('wasel14-git-feature-team.vercel.app'));
  assert(isVercelPreviewUrl('wasel-abc123-team.vercel.app'));
  assert(!isVercelPreviewUrl('attacker.vercel.app'));
  assert(!isVercelPreviewUrl('evil-wasel14.vercel.app'));
  assert(!isVercelPreviewUrl('wasel14.vercel.app.evil.com'));
  assert(!isVercelPreviewUrl('anything.vercel-dev.com'));
});

Deno.test('local origins are excluded by default and available only when explicitly enabled', () => {
  const defaults = buildAllowedOrigins('https://wasel14.online');
  assert(!defaults.includes('http://localhost:5173'));
  assertEquals(resolveAllowedOrigin('http://localhost:5173', 'https://wasel14.online'), null);

  const localEnabled = buildAllowedOrigins('https://wasel14.online', null, true);
  assert(localEnabled.includes('http://localhost:5173'));
  assertEquals(
    resolveAllowedOrigin('http://localhost:5173', 'https://wasel14.online', null, true),
    'http://localhost:5173',
  );
});

Deno.test('preview mode admits only this project\'s Vercel hosts over https, never a wildcard', () => {
  Deno.env.set('ALLOW_PREVIEW_ORIGINS', 'true');
  try {
    const base = 'https://wasel14.online';
    // No wildcard pseudo-origin may leak into the allow-list.
    assert(!buildAllowedOrigins(base).some(origin => origin.includes('*')));

    assertEquals(
      resolveAllowedOrigin('https://wasel14-git-feature-team.vercel.app', base),
      'https://wasel14-git-feature-team.vercel.app',
    );
    // Attacker-owned hosts must stay rejected even with preview mode on.
    assertEquals(resolveAllowedOrigin('https://attacker.vercel.app', base), null);
    assertEquals(resolveAllowedOrigin('https://evil-wasel14.vercel.app', base), null);
    assertEquals(resolveAllowedOrigin('https://wasel14.vercel.app.evil.com', base), null);
    // Plain http is never accepted for a preview host.
    assertEquals(resolveAllowedOrigin('http://wasel14-git-feature-team.vercel.app', base), null);
  } finally {
    Deno.env.delete('ALLOW_PREVIEW_ORIGINS');
  }
});

Deno.test('preview hosts are rejected when preview mode is off', () => {
  Deno.env.delete('ALLOW_PREVIEW_ORIGINS');
  assertEquals(
    resolveAllowedOrigin('https://wasel14-git-feature-team.vercel.app', 'https://wasel14.online'),
    null,
  );
});

Deno.test('www variants derive from the base URL without inventing hosts', () => {
  const bare = buildAllowedOrigins('https://wasel14.online');
  assert(bare.includes('https://wasel14.online'));
  assert(bare.includes('https://www.wasel14.online'));
  assert(!bare.includes('https://online'));

  const www = buildAllowedOrigins('https://www.wasel14.online');
  assert(www.includes('https://wasel14.online'));
  assert(www.includes('https://www.wasel14.online'));
  assert(!www.includes('https://www.www.wasel14.online'));

  // A sub-domain base must not widen to its parent domain.
  const sub = buildAllowedOrigins('https://app.example.com');
  assert(!sub.includes('https://example.com'));
  assert(sub.includes('https://www.app.example.com'));

  // Hosts without a registrable domain get no www variants at all.
  const local = buildAllowedOrigins('http://localhost:5173');
  assert(!local.some(origin => origin.includes('www.localhost')));
});
