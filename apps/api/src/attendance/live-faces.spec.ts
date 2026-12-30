import { LiveFaces } from './live-faces.js';

const T0 = new Date('2026-10-24T02:00:00Z');
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

describe('LiveFaces', () => {
  it('เก็บผลล่าสุดของแต่ละคาบ ทับของเก่า', () => {
    const store = new LiveFaces();
    store.set('s1', T0, [{ box: [0, 0, 0.1, 0.1], userId: 'a', kind: 'match' }], true);
    store.set('s1', at(1), [{ box: [0.5, 0.5, 0.6, 0.6], userId: null, kind: 'unknown' }], false);
    expect(store.get('s1', at(1))).toEqual({
      at: at(1),
      mirrored: false,
      faces: [{ box: [0.5, 0.5, 0.6, 0.6], userId: null, kind: 'unknown' }],
    });
    expect(store.get('s2', at(1))).toBeNull();
  });

  it('เก่ากว่า 5 วิถือว่าไม่มี (กล้องหยุดส่งแล้ว) และลบทิ้ง', () => {
    const store = new LiveFaces();
    store.set('s1', T0, [], true);
    expect(store.get('s1', at(5))).not.toBeNull();
    expect(store.get('s1', at(5.1))).toBeNull();
    expect(store.get('s1', at(1))).toBeNull();
  });

  it('recent_list_keeps_60s_and_dedupes_users: เก็บคนที่เห็นใน 60 วิล่าสุด คนละหนึ่งแถว', () => {
    const store = new LiveFaces();
    store.set(
      's1',
      T0,
      [
        { box: [0, 0, 0.1, 0.1], userId: 'a', kind: 'review' },
        { box: [0.2, 0, 0.3, 0.1], userId: 'b', kind: 'match' },
        { box: [0.4, 0, 0.5, 0.1], userId: null, kind: 'unknown' },
      ],
      false,
    );
    store.set('s1', at(30), [{ box: [0, 0, 0.1, 0.1], userId: 'a', kind: 'match' }], false);
    store.set('s2', at(30), [{ box: [0, 0, 0.1, 0.1], userId: 'c', kind: 'match' }], false);
    // ล่าสุดก่อน คนเดิมเก็บเวลาและชนิดล่าสุด ไม่รู้จักไม่เก็บ
    expect(store.recent('s1', at(30))).toEqual([
      { userId: 'a', kind: 'match', at: at(30) },
      { userId: 'b', kind: 'match', at: T0 },
    ]);
    expect(store.recent('s1', at(60))).toHaveLength(2);
    expect(store.recent('s1', at(60.1))).toEqual([{ userId: 'a', kind: 'match', at: at(30) }]);
    expect(store.recent('s1', at(91))).toEqual([]);
    expect(store.recent('s2', at(30))).toEqual([{ userId: 'c', kind: 'match', at: at(30) }]);
    expect(store.recent('none', at(30))).toEqual([]);
  });

  it('คาบที่จบไปแล้วไม่ค้างในหน่วยความจำ แม้ไม่มีใครเปิดดู', () => {
    const store = new LiveFaces();
    const { seen } = store as unknown as { seen: Map<string, unknown> };
    store.set('s1', T0, [{ box: [0, 0, 0.1, 0.1], userId: 'a', kind: 'match' }], false);
    store.set('s2', at(60), [], false);
    expect([...seen.keys()]).toEqual(['s1']);
    store.set('s2', at(61), [], false);
    expect(seen.size).toBe(0);
  });

  it('เฟรมเก่ามาช้าไม่ทับเวลาที่เห็นล่าสุด', () => {
    const store = new LiveFaces();
    store.set('s1', at(10), [{ box: [0, 0, 0.1, 0.1], userId: 'a', kind: 'match' }], false);
    store.set('s1', at(5), [{ box: [0, 0, 0.1, 0.1], userId: 'a', kind: 'review' }], false);
    expect(store.recent('s1', at(10))).toEqual([{ userId: 'a', kind: 'match', at: at(10) }]);
  });
});
