# Vercel Production Environment Variables — Auth Checklist

Set these in **Vercel → Project Settings → Environment Variables**.
Mark each as **Production** environment. Server-only vars must NOT have the `VITE_` prefix.

## Required for auth to work at all

| Variable | Value | Scope |
|---|---|---|
| `SUPABASE_URL` | `https://abkppuprydocccriuitk.supabase.co` | Server |
| `SUPABASE_ANON_KEY` | `sb_publishable_<your_publishable_key>` | Server |
| `VITE_SUPABASE_URL` | `https://abkppuprydocccriuitk.supabase.co` | Client |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_<your_publishable_key>` | Client |
| `VITE_SUPABASE_ANON_KEY` | `sb_publishable_<your_publishable_key>` | Client |
| `VITE_APP_URL` | `https://www.wasel14.online` | Client |
| `VITE_AUTH_CALLBACK_PATH` | `/app/auth/callback` | Client |
| `VITE_EDGE_FUNCTION_NAME` | `make-server-0b1f4071` | Client |
| `VITE_EDGE_FUNCTIONS_BASE_URL` | `https://abkppuprydocccriuitk.supabase.co/functions/v1` | Client |
| `VITE_API_URL` | `https://abkppuprydocccriuitk.supabase.co/functions/v1/make-server-0b1f4071` | Client |
| `VITE_DATA_PATH` | `edge` | Client |

## Required for OAuth (Google / Facebook)

Configure provider credentials in **Supabase Dashboard → Authentication → Sign In / Providers**. Do not put Google or Facebook client secrets in Vercel or any `VITE_*` variable.

- Google: enable the provider and enter the Google OAuth Web Client ID and Client Secret.
- Facebook: enable the provider and enter the Facebook App ID and App Secret.
- The provider-facing callback URL for both providers is:
  `https://abkppuprydocccriuitk.supabase.co/auth/v1/callback`
- Register that exact callback URL in Google Cloud Console and Meta for Developers.

## Required in Supabase Dashboard (not Vercel)

Go to **Supabase → Authentication → URL Configuration → Redirect URLs** and add:
```
https://www.wasel14.online/app/auth/callback
https://wasel14.online/app/auth/callback
```

Go to **Supabase → Authentication → URL Configuration → Site URL**:
```
https://www.wasel14.online
```

## Required in Google Cloud Console

Go to **APIs & Services → Credentials → OAuth 2.0 Client → Authorized redirect URIs** and add:
```
https://abkppuprydocccriuitk.supabase.co/auth/v1/callback
```

## Required in Facebook Developer Console

Go to **Facebook Login → Settings → Valid OAuth Redirect URIs** and add:
```
https://abkppuprydocccriuitk.supabase.co/auth/v1/callback
```

## Notes

- `SUPABASE_URL` and `SUPABASE_ANON_KEY` (without `VITE_` prefix) are read by
  `api/auth/callback.ts` (the Vercel serverless function). Without them the
  server-side code exchange fails and every OAuth/email-link sign-in redirects
  to the error page.
- `VITE_*` vars are inlined into the browser bundle at build time by Vite.
  They must be set in Vercel as **Production** environment variables before
  triggering a new deployment.
- Do NOT set `VITE_ALLOW_DIRECT_SUPABASE_FALLBACK=true` in production.
  Profile creation now falls back automatically without this flag.
