import { FaceResults, type FaceResult } from './face-results.js';

const START = new Date('2026-10-23T02:00:00Z');
const r = (kind: FaceResult['kind']): FaceResult => ({
  kind,
  settled: false,
  liveness: 'unchecked',
});

function setup() {
  let now = START.getTime();
  const results = new FaceResults(() => new Date(now));
  return { results, advance: (ms: number) => (now += ms) };
}

describe('FaceResults', () => {
  it('ได้ผลของเฟรมที่เก็บไว้ ตามลำดับหน้า', () => {
    const { results } = setup();
    results.put('cam1', 'f1', [r('match'), r('unknown')]);
    expect(results.get('cam1', 'f1')).toEqual([r('match'), r('unknown')]);
  });

  it('เฟรมที่ไม่รู้จักได้ null', () => {
    const { results } = setup();
    expect(results.get('cam1', 'f1')).toBeNull();
    results.put('cam1', 'f1', []);
    expect(results.get('cam1', 'f2')).toBeNull();
    expect(results.get('cam1', 'f1')).toEqual([]);
  });

  it('frameId ของกล้องอื่นได้ null', () => {
    const { results } = setup();
    results.put('cam1', 'f1', [r('match')]);
    expect(results.get('cam2', 'f1')).toBeNull();
  });

  it('เก็บไม่เกิน 10 เฟรมต่อกล้อง ทิ้งเฟรมเก่าสุด', () => {
    const { results } = setup();
    for (let i = 1; i <= 11; i++) results.put('cam1', `f${i}`, [r('match')]);
    expect(results.get('cam1', 'f1')).toBeNull();
    expect(results.get('cam1', 'f2')).not.toBeNull();
    expect(results.get('cam1', 'f11')).not.toBeNull();
    // กล้องอื่นไม่โดนนับรวม
    results.put('cam2', 'g1', [r('review')]);
    expect(results.get('cam2', 'g1')).toEqual([r('review')]);
  });

  it('เกิน 60 วินาทีได้ null', () => {
    const { results, advance } = setup();
    results.put('cam1', 'f1', [r('match')]);
    advance(60_000);
    expect(results.get('cam1', 'f1')).not.toBeNull();
    advance(1);
    expect(results.get('cam1', 'f1')).toBeNull();
  });

  it('frameId เดิมส่งซ้ำ ใช้ผลล่าสุด', () => {
    const { results } = setup();
    results.put('cam1', 'f1', [r('unknown')]);
    results.put('cam1', 'f1', [r('match')]);
    expect(results.get('cam1', 'f1')).toEqual([r('match')]);
  });
});
