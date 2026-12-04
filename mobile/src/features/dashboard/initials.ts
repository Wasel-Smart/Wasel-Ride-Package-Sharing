/** "Layla Nasser" → "LN"; falls back to "W" so the avatar is never blank. */
export function getInitials(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(word => Array.from(word)[0] ?? '')
    .join('');
  return letters ? letters.toUpperCase() : 'W';
}
