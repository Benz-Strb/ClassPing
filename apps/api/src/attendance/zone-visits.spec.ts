import { Logger } from '@nestjs/common';
import { DoorEntries } from '../door/door-entries.js';
import type { DoorRepo } from '../door/door.repo.js';
import { OpenTrips } from '../door/open-trips.js';
import { StudentZones, ZONE_TTL_MS } from './student-zones.js';
import { REVISIT_MS, ZoneVisits } from './zone-visits.js';

const START = new Date('2026-10-23T02:00:00Z');
const END = new Date('2026-10-23T05:00:00Z');

function setup(initial: string[] = []) {
  let open = [...initial];
  let now = START.getTime();
  const clock = () => new Date(now);
  let failLoad = false;
  const repo = {
    openTripUserIds: async () => {
      if (failLoad) throw new Error('db down');
      return open;
    },
  } as unknown as DoorRepo;
  const zones = new StudentZones(clock);
  const openTrips = new OpenTrips(repo, clock);
  const entries = new DoorEntries(clock);
  const visits = new ZoneVisits(zones, openTrips, entries, clock);
  return {
    visits,
    zones,
    openTrips,
    entries,
    now: () => new Date(now),
    advance: (ms: number) => (now += ms),
    loadFails: () => (failLoad = true),
    // กลับห้องแล้ว: ฐานข้อมูลปิดรอบ และ OpenTrips เอาออก
    close: async (userId: string) => {
      open = open.filter((u) => u !== userId);
      await openTrips.remove('s1', userId);
    },
  };
}

describe('ZoneVisits', () => {
  it('entry_with_open_trips_requests_visit_of_their_zones', async () => {
    const t = setup(['a', 'b', 'c']);
    t.zones.set('s1', 'a', 'z1');
    t.zones.set('s1', 'b', 'z2');
    t.zones.set('s1', 'c', 'z1'); // โซนเดียวกับ a ได้ครั้งเดียว
    t.visits.requestFromEntry('s1', t.now(), ['a', 'b', 'c']);
    expect((await t.visits.due('s1', t.now())).sort()).toEqual(['z1', 'z2']);
    // ส่งไปแล้ว ถามซ้ำไม่ได้อีก
    expect(await t.visits.due('s1', t.now())).toEqual([]);
  });

  it('ไม่มีขาเข้า ยังไม่ครบ 90 วิ ไม่ต้องเยี่ยม', async () => {
    const t = setup(['a']);
    t.zones.set('s1', 'a', 'z1');
    expect(await t.visits.due('s1', t.now())).toEqual([]);
    t.advance(REVISIT_MS - 1);
    expect(await t.visits.due('s1', t.now())).toEqual([]);
  });

  it('unknown_zone_user_skipped', async () => {
    const t = setup(['a', 'b']);
    t.zones.set('s1', 'a', 'z1');
    t.visits.requestFromEntry('s1', t.now(), ['a', 'b']);
    expect(await t.visits.due('s1', t.now())).toEqual(['z1']);
  });

  it('revisit_every_90s_while_out', async () => {
    const t = setup(['a']);
    t.zones.set('s1', 'a', 'z1');
    t.visits.requestFromEntry('s1', t.now(), ['a']);
    expect(await t.visits.due('s1', t.now())).toEqual(['z1']);
    t.advance(30_000);
    expect(await t.visits.due('s1', t.now())).toEqual([]);
    t.advance(REVISIT_MS - 30_000);
    expect(await t.visits.due('s1', t.now())).toEqual(['z1']);
    t.advance(1_000);
    expect(await t.visits.due('s1', t.now())).toEqual([]);
    t.advance(REVISIT_MS);
    expect(await t.visits.due('s1', t.now())).toEqual(['z1']);
  });

  it('ไม่มีขาเข้าเลย ก็เยี่ยมเมื่อออกนอกห้องครบ 90 วิ', async () => {
    const t = setup(['a']);
    t.zones.set('s1', 'a', 'z1');
    expect(await t.visits.due('s1', t.now())).toEqual([]);
    t.advance(REVISIT_MS);
    expect(await t.visits.due('s1', t.now())).toEqual(['z1']);
  });

  it('ขาเข้าใหม่หลังส่งไปแล้ว ได้เยี่ยมอีกโดยไม่ต้องรอ 90 วิ', async () => {
    const t = setup(['a']);
    t.zones.set('s1', 'a', 'z1');
    t.visits.requestFromEntry('s1', t.now(), ['a']);
    expect(await t.visits.due('s1', t.now())).toEqual(['z1']);
    t.advance(10_000);
    t.visits.requestFromEntry('s1', t.now(), ['a']);
    t.advance(1_000);
    expect(await t.visits.due('s1', t.now())).toEqual(['z1']);
  });

  it('บอร์ดถามพร้อมกันสองครั้ง ขาเข้าเดียวได้เยี่ยมครั้งเดียว', async () => {
    const t = setup(['a']);
    t.zones.set('s1', 'a', 'z1');
    t.visits.requestFromEntry('s1', t.now(), ['a']);
    const [first, second] = await Promise.all([
      t.visits.due('s1', t.now()),
      t.visits.due('s1', t.now()),
    ]);
    expect([...first, ...second]).toEqual(['z1']);
  });

  it('visit_cleared_after_trip_closed', async () => {
    const t = setup(['a', 'b']);
    t.zones.set('s1', 'a', 'z1');
    t.zones.set('s1', 'b', 'z2');
    t.visits.requestFromEntry('s1', t.now(), ['a', 'b']);
    await t.close('a');
    expect(await t.visits.due('s1', t.now())).toEqual(['z2']);
    await t.close('b');
    t.advance(REVISIT_MS);
    expect(await t.visits.due('s1', t.now())).toEqual([]);
  });

  it('คนหนึ่งกลับแล้ว แต่ยังมีคนนอกห้องโซนเดียวกัน โซนนั้นยังต้องเยี่ยม', async () => {
    const t = setup(['a', 'b']);
    t.zones.set('s1', 'a', 'z1');
    t.zones.set('s1', 'b', 'z1');
    t.visits.requestFromEntry('s1', t.now(), ['a', 'b']);
    await t.close('a');
    expect(await t.visits.due('s1', t.now())).toEqual(['z1']);
  });

  it('แยกตามคาบ', async () => {
    const t = setup(['a']);
    t.zones.set('s1', 'a', 'z1');
    t.zones.set('s2', 'a', 'z9');
    t.visits.requestFromEntry('s1', t.now(), ['a']);
    expect(await t.visits.due('s2', t.now())).toEqual([]);
    expect(await t.visits.due('s1', t.now())).toEqual(['z1']);
  });

  it('ไม่มีใครนอกห้องแล้ว ลบสถานะของคาบ', async () => {
    const t = setup(['a']);
    t.zones.set('s1', 'a', 'z1');
    t.visits.requestFromEntry('s1', t.now(), ['a']);
    expect(t.visits.size()).toBe(1);
    await t.close('a');
    await t.visits.due('s1', t.now());
    expect(t.visits.size()).toBe(0);
  });

  it('คาบที่ไม่มีใครถามต่อ ครบ 12 ชั่วโมงถูกลบ', async () => {
    const t = setup(['a']);
    t.zones.set('s1', 'a', 'z1');
    t.visits.requestFromEntry('s1', t.now(), ['a']);
    t.advance(ZONE_TTL_MS);
    t.visits.requestFromEntry('s2', t.now(), ['a']);
    expect(t.visits.size()).toBe(1);
  });

  it('อ่านรอบนอกห้องไม่ได้ log แล้วไม่ต้องเยี่ยม', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const t = setup(['a']);
    t.loadFails();
    await expect(t.visits.due('s1', t.now())).resolves.toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  describe('entryFor', () => {
    it('ขาเข้าล่าสุดก่อนเวลาที่เห็น ภายใน 3 นาที', () => {
      const t = setup();
      const seen = new Date(START.getTime() + 10 * 60_000);
      t.entries.add('s1', new Date(seen.getTime() - 170_000), END);
      t.entries.add('s1', new Date(seen.getTime() - 60_000), END);
      t.entries.add('s1', new Date(seen.getTime() + 5_000), END); // หลังเห็น ไม่นับ
      expect(t.visits.entryFor('s1', seen)).toEqual(new Date(seen.getTime() - 60_000));
    });

    it('ครบ 3 นาทีพอดียังนับ เกินไม่นับ', () => {
      const t = setup();
      const seen = new Date(START.getTime() + 10 * 60_000);
      t.entries.add('s1', new Date(seen.getTime() - 180_000), END);
      expect(t.visits.entryFor('s1', seen)).toEqual(new Date(seen.getTime() - 180_000));
      expect(t.visits.entryFor('s1', new Date(seen.getTime() + 1))).toBeNull();
    });

    it('ไม่มีขาเข้า ได้ null', () => {
      const t = setup();
      expect(t.visits.entryFor('s1', START)).toBeNull();
    });
  });
});
