// Intentionally empty.
//
// This file previously contained `declare module '@supabase/supabase-js' { ... }` with no
// top-level import/export. In a script-style .d.ts that is an AMBIENT module declaration, which
// REPLACES the real @supabase/supabase-js types instead of augmenting them. The result was a
// non-generic SupabaseClient, optional `channel`/`auth`/`unsubscribe`, and `any` everywhere
// (hence the TS7006 / TS2722 / TS2315 errors in `npm run build`).
//
// Do not re-add module declarations for @supabase/supabase-js here. The package ships complete,
// generic types. If a project-specific extension is ever needed, use a real augmentation in a
// file that has a top-level `import`/`export`.
export {};
