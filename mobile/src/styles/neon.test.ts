import { formatClock, fs, makePx, mixColors, quadraticPoints, segmentStyle, seriesToPoints } from './neon';

describe('neon helpers', () => {
  describe('fs', () => {
    it('never returns less than the legibility floor', () => {
      expect(fs(makePx(300), 20)).toBe(11);
    });

    it('scales above the floor on larger screens', () => {
      expect(fs(makePx(426), 24)).toBe(12);
    });
  });

  describe('mixColors', () => {
    it('returns the endpoints at t=0 and t=1', () => {
      expect(mixColors('#000000', '#ffffff', 0)).toBe('#000000');
      expect(mixColors('#000000', '#ffffff', 1)).toBe('#ffffff');
    });

    it('interpolates and clamps', () => {
      expect(mixColors('#000000', '#ffffff', 0.5)).toBe('#808080');
      expect(mixColors('#000000', '#ffffff', 5)).toBe('#ffffff');
    });
  });

  describe('makePx', () => {
    it('never scales beyond the layout cap (screens wider than 520dp)', () => {
      expect(makePx(852)(100)).toBe(makePx(520)(100));
      expect(makePx(520)(852)).toBe(520);
    });

    it('scales proportionally on narrower screens', () => {
      expect(makePx(426)(100)).toBe(50);
    });

    it('caps the layout width on tablets', () => {
      expect(makePx(2000)(852)).toBe(520);
    });
  });

  describe('segmentStyle', () => {
    it('centres a horizontal segment on its midpoint', () => {
      const style = segmentStyle({ x: 0, y: 0 }, { x: 10, y: 0 }, 2);
      expect(style.left).toBe(0);
      expect(style.top).toBe(-1);
      expect(style.width).toBe(10);
      expect(style.height).toBe(2);
      expect(style.transform).toEqual([{ rotate: '0rad' }]);
    });

    it('computes length and angle for a diagonal segment', () => {
      const style = segmentStyle({ x: 0, y: 0 }, { x: 3, y: 4 }, 2);
      expect(style.width).toBeCloseTo(5);
      expect(style.transform[0]?.rotate).toBe(`${Math.atan2(4, 3)}rad`);
    });
  });

  describe('quadraticPoints', () => {
    it('starts and ends on the given anchors', () => {
      const pts = quadraticPoints({ x: 0, y: 0 }, { x: 5, y: 10 }, { x: 10, y: 0 }, 8);
      expect(pts).toHaveLength(9);
      expect(pts[0]).toEqual({ x: 0, y: 0 });
      expect(pts[8]).toEqual({ x: 10, y: 0 });
    });
  });

  describe('seriesToPoints', () => {
    it('returns nothing for degenerate input', () => {
      expect(seriesToPoints([1], 100, 50)).toEqual([]);
      expect(seriesToPoints([1, 2], 0, 50)).toEqual([]);
    });

    it('maps a rising series to a rising line (smaller y is higher)', () => {
      const pts = seriesToPoints([1, 2, 3, 4], 90, 60);
      expect(pts).toHaveLength(4);
      expect(pts[0]?.x).toBe(0);
      expect(pts[3]?.x).toBe(90);
      expect((pts[3]?.y ?? 0) < (pts[0]?.y ?? 0)).toBe(true);
    });

    it('does not divide by zero on a flat series', () => {
      const pts = seriesToPoints([5, 5, 5], 60, 30);
      expect(pts.every(p => Number.isFinite(p.y))).toBe(true);
    });
  });

  describe('formatClock', () => {
    it('formats midnight hour as 12 AM', () => {
      expect(formatClock(new Date(2026, 0, 1, 0, 29))).toBe('12:29 AM');
    });

    it('formats noon as 12 PM', () => {
      expect(formatClock(new Date(2026, 0, 1, 12, 0))).toBe('12:00 PM');
    });

    it('formats afternoon hours in 12h time', () => {
      expect(formatClock(new Date(2026, 0, 1, 13, 5))).toBe('1:05 PM');
    });
  });
});
