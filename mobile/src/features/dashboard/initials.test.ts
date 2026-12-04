import { getInitials } from './initials';

describe('getInitials', () => {
  it('uses the first letters of the first two words, uppercased', () => {
    expect(getInitials('layla nasser')).toBe('LN');
  });

  it('handles a single word', () => {
    expect(getInitials('Omar')).toBe('O');
  });

  it('ignores extra words and whitespace', () => {
    expect(getInitials('  Ali   bin   Said ')).toBe('AB');
  });

  it('supports Arabic names without mangling characters', () => {
    expect(getInitials('ليلى ناصر')).toBe('لن');
  });

  it('falls back to W for empty input', () => {
    expect(getInitials('')).toBe('W');
    expect(getInitials('   ')).toBe('W');
  });
});
