import { StudentZones, ZONE_TTL_MS } from './student-zones.js';

const START = new Date('2026-10-23T02:00:00Z');

function setup() {
  let now = START.getTime();
  const zones = new StudentZones(() => new Date(now));
  return { zones, advance: (ms: number) => (now += ms) };
}

describe('StudentZones', () => {
  it('จำโซนล่าสุดของแต่ละคนแยกตามคาบ', () => {
    const { zones } = setup();
    expect(zones.get('s1', 'a')).toBeNull();
    zones.set('s1', 'a', 'z1');
    zones.set('s1', 'a', 'z2');
    zones.set('s2', 'a', 'z9');
    expect(zones.get('s1', 'a')).toBe('z2');
    expect(zones.get('s2', 'a')).toBe('z9');
    expect(zones.get('s1', 'b')).toBeNull();
  });

  it('คาบที่เริ่มจำเกิน 12 ชั่วโมงถูกลบทั้งคาบ', () => {
    const { zones, advance } = setup();
    zones.set('s1', 'a', 'z1');
    advance(ZONE_TTL_MS - 1);
    zones.set('s1', 'b', 'z2');
    expect(zones.get('s1', 'a')).toBe('z1');
    advance(1);
    expect(zones.get('s1', 'a')).toBeNull();
    expect(zones.get('s1', 'b')).toBeNull();
    expect(zones.size()).toBe(0);
  });
});
