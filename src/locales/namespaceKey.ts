/**
 * Reserved top-level key inside each generated language table (en.json / ar.json).
 *
 * Every locale chunk is spread into ONE flat table, so two chunks that define the same
 * key (`cancel`, `title`, `description`, `phone`, ...) silently overwrite each other and the
 * last chunk wins for every call site. To keep `tx('chunk.key')` correct, the builder in
 * translations.ts also records, under this key, the chunk-scoped value of every key that a
 * later chunk shadowed. `lookup()` in tx.ts tries this namespaced value first and only then
 * falls back to the flat table.
 *
 * This module is intentionally tiny and import-free: tx.ts is part of the eager bundle and
 * must not pull the locale chunks in just to read a constant.
 */
export const NAMESPACE_KEY = '__ns';
