import type { CameraIdentity } from './camera.repo.js';
import {
  COMMAND_TTL_MS,
  MAX_SNAPSHOTS,
  REDELIVER_MS,
  SETUP_MS,
  SetupCommands,
  SNAPSHOT_TTL_MS,
} from './setup-commands.js';

const T0 = new Date('2026-11-26T03:00:00Z').getTime();
const front: CameraIdentity = { id: 'cam1', roomId: 'r1', kind: 'front' };
const door: CameraIdentity = { id: 'cam2', roomId: 'r1', kind: 'door' };
const overview: CameraIdentity = { id: 'cam3', roomId: 'r1', kind: 'overview' };

const jpeg = (fill = 1, size = 100) => {
  const buffer = Buffer.alloc(size, fill);
  buffer.set([0xff, 0xd8, 0xff]);
  return { buffer, mimetype: 'image/jpeg', size };
};

function make() {
  let t = T0;
  const store = new SetupCommands(() => new Date(t));
  return {
    store,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('SetupCommands', () => {
  it('setup_mode_expires: เปิดโหมดตั้งค่า 10 นาทีแล้วกลับเป็นถามช้า', () => {
    const { store, advance } = make();
    expect(store.poll(front).setup).toBe(false);
    const { setupUntil } = store.startSetup('cam1');
    expect(setupUntil).toBe(new Date(T0 + SETUP_MS).toISOString());
    expect(store.poll(front).setup).toBe(true);
    advance(SETUP_MS - 1);
    expect(store.poll(front).setup).toBe(true);
    advance(1);
    expect(store.poll(front).setup).toBe(false);
  });

  it('เปิดโหมดตั้งค่าแล้วสั่งถาม preset ให้เลย ไม่ซ้ำถ้ายังค้างอยู่', () => {
    const { store } = make();
    const first = store.startSetup('cam1');
    const again = store.startSetup('cam1');
    expect(again.commandId).toBe(first.commandId);
    expect(store.poll(front).commands).toEqual([{ id: first.commandId, type: 'presets' }]);
  });

  it('commands_delivered_once_and_acked: ส่งครั้งเดียว ไม่ตอบใน 60 วิส่งซ้ำ ตอบแล้วไม่กลับมาอีก', () => {
    const { store, advance } = make();
    const goto = store.enqueue('cam1', 'goto', '3', false);
    expect(store.poll(front).commands).toEqual([{ id: goto.id, type: 'goto', preset: '3' }]);
    expect(store.poll(front).commands).toEqual([]);
    advance(REDELIVER_MS - 1);
    expect(store.poll(front).commands).toEqual([]);
    advance(1);
    expect(store.poll(front).commands.map((c) => c.id)).toEqual([goto.id]);

    store.ack(front, goto.id, { ok: true }, undefined);
    advance(REDELIVER_MS * 2);
    expect(store.poll(front).commands).toEqual([]);
    expect(store.list('cam1')).toEqual([
      expect.objectContaining({ id: goto.id, status: 'done', error: null }),
    ]);
    expect(() => store.ack(front, goto.id, { ok: true }, undefined)).toThrow(
      expect.objectContaining({ status: 409, code: 'COMMAND_DONE' }),
    );
  });

  it('คำสั่งที่ไม่มีใครตอบใน 5 นาทีถูกทิ้ง แอดมินเห็นว่าหมดเวลา', () => {
    const { store, advance } = make();
    const shot = store.enqueue('cam1', 'snapshot', '3', true);
    expect(store.poll(front).commands).toEqual([
      { id: shot.id, type: 'snapshot', preset: '3', force: true },
    ]);
    advance(COMMAND_TTL_MS);
    expect(store.poll(front).commands).toEqual([]);
    expect(store.list('cam1')).toEqual([
      expect.objectContaining({ id: shot.id, status: 'expired' }),
    ]);
    expect(() => store.ack(front, shot.id, { ok: true }, undefined)).toThrow(
      expect.objectContaining({ status: 409, code: 'COMMAND_EXPIRED' }),
    );
  });

  it('สั่งงานแล้วเปิดโหมดตั้งค่าด้วย บอร์ดจะถามถี่', () => {
    const { store } = make();
    store.enqueue('cam1', 'goto', '1', false);
    expect(store.poll(front).setup).toBe(true);
  });

  it('คำสั่งของกล้องอื่นหรือ id ที่ไม่มี ได้ 404', () => {
    const { store } = make();
    const cmd = store.enqueue('cam9', 'goto', '1', false);
    expect(() => store.ack(front, cmd.id, { ok: true }, undefined)).toThrow(
      expect.objectContaining({ status: 404, code: 'COMMAND_NOT_FOUND' }),
    );
    expect(() => store.ack(front, 'nope', { ok: true }, undefined)).toThrow(
      expect.objectContaining({ status: 404, code: 'COMMAND_NOT_FOUND' }),
    );
  });

  it('กล้องที่ไม่ใช่ front ถาม/ตอบคำสั่งไม่ได้ (403)', () => {
    const { store } = make();
    for (const camera of [door, overview]) {
      expect(() => store.poll(camera)).toThrow(
        expect.objectContaining({ status: 403, code: 'NOT_FRONT_CAMERA' }),
      );
      expect(() => store.ack(camera, 'x', { ok: true }, undefined)).toThrow(
        expect.objectContaining({ status: 403, code: 'NOT_FRONT_CAMERA' }),
      );
    }
  });

  it('ผลรายชื่อ preset เก็บไว้ให้หน้าแอดมิน', () => {
    const { store } = make();
    expect(store.presets('cam1')).toEqual({ presets: null, reportedAt: null });
    const { commandId } = store.startSetup('cam1');
    store.ack(front, commandId, { ok: true, presets: [{ token: '1', name: 'หน้า' }] }, undefined);
    expect(store.presets('cam1')).toEqual({
      presets: [{ token: '1', name: 'หน้า' }],
      reportedAt: new Date(T0).toISOString(),
    });
  });

  it('ผลผิดรูปแบบได้ 400 และคำสั่งยังรอผลอยู่', () => {
    const { store } = make();
    const { commandId } = store.startSetup('cam1');
    expect(() => store.ack(front, commandId, { ok: true, presets: 'x' }, undefined)).toThrow(
      expect.objectContaining({ status: 400, code: 'BAD_RESULT' }),
    );
    const goto = store.enqueue('cam1', 'goto', '1', false);
    expect(() => store.ack(front, goto.id, undefined, jpeg())).toThrow(
      expect.objectContaining({ status: 400, code: 'BAD_RESULT' }),
    );
    expect(store.list('cam1').every((c) => c.status === 'delivered' || c.status === 'queued')).toBe(
      true,
    );
  });

  it('บอร์ดตอบว่าทำไม่ได้ แอดมินเห็นข้อความ', () => {
    const { store } = make();
    const goto = store.enqueue('cam1', 'goto', '1', false);
    store.ack(front, goto.id, { ok: false, error: 'PATROL_ACTIVE' }, undefined);
    expect(store.list('cam1')[0]).toMatchObject({ status: 'error', error: 'PATROL_ACTIVE' });
  });

  it('snapshot_kept_5_min_only: ภาพนิ่งเก็บในหน่วยความจำ ใหม่ทับเก่า หมด 5 นาทีหาย', () => {
    vi.useFakeTimers();
    const { store, advance } = make();
    const first = store.enqueue('cam1', 'snapshot', '3', false);
    store.ack(front, first.id, undefined, jpeg(1));
    advance(60_000);
    vi.advanceTimersByTime(60_000);
    const second = store.enqueue('cam1', 'snapshot', '3', false);
    store.ack(front, second.id, undefined, jpeg(2));
    expect(store.snapshot('cam1', '3')?.[5]).toBe(2);
    expect(store.list('cam1').find((c) => c.id === second.id)?.status).toBe('done');

    advance(SNAPSHOT_TTL_MS - 1);
    expect(store.snapshot('cam1', '3')).not.toBeNull();
    advance(1);
    expect(store.snapshot('cam1', '3')).toBeNull();
  });

  it('ภาพนิ่งถูกลบจากหน่วยความจำเองเมื่อครบ 5 นาที แม้ไม่มีใครมาขอดู', () => {
    vi.useFakeTimers();
    const { store } = make();
    const cmd = store.enqueue('cam1', 'snapshot', '3', false);
    store.ack(front, cmd.id, undefined, jpeg());
    expect(store.snapshotCount('cam1')).toBe(1);
    vi.advanceTimersByTime(SNAPSHOT_TTL_MS);
    expect(store.snapshotCount('cam1')).toBe(0);
  });

  it(`เก็บภาพนิ่งไม่เกิน ${MAX_SNAPSHOTS} ภาพต่อกล้อง ทิ้งภาพเก่าสุด`, () => {
    vi.useFakeTimers();
    const { store, advance } = make();
    for (let i = 0; i <= MAX_SNAPSHOTS; i++) {
      const cmd = store.enqueue('cam1', 'snapshot', `p${i}`, false);
      store.ack(front, cmd.id, undefined, jpeg());
      advance(1);
    }
    expect(store.snapshotCount('cam1')).toBe(MAX_SNAPSHOTS);
    expect(store.snapshot('cam1', 'p0')).toBeNull();
    expect(store.snapshot('cam1', `p${MAX_SNAPSHOTS}`)).not.toBeNull();
  });

  it('ภาพนิ่งที่ไม่ใช่ JPEG ไม่รับ', () => {
    const { store } = make();
    const cmd = store.enqueue('cam1', 'snapshot', '3', false);
    const png = { buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]), mimetype: 'image/jpeg', size: 4 };
    expect(() => store.ack(front, cmd.id, undefined, png)).toThrow(
      expect.objectContaining({ status: 400, code: 'UNSUPPORTED_IMAGE' }),
    );
    expect(store.snapshot('cam1', '3')).toBeNull();
  });

  it('งานค้างเกินจำนวนที่รับได้ ได้ 429', () => {
    const { store } = make();
    expect(() => {
      for (let i = 0; i < 100; i++) store.enqueue('cam1', 'goto', '1', false);
    }).toThrow(expect.objectContaining({ status: 429, code: 'TOO_MANY_COMMANDS' }));
  });
});

describe('รายการคำสั่งในหน้าแอดมิน', () => {
  it('คำสั่งที่บอร์ดไม่ตอบเปลี่ยนเป็นหมดเวลาเอง แม้บอร์ดไม่ได้ถามเข้ามา', () => {
    const { store, advance } = make();
    store.enqueue('cam1', 'snapshot', '1', false);
    expect(store.list('cam1')[0].status).toBe('queued');
    advance(COMMAND_TTL_MS + 1);
    expect(store.list('cam1')[0].status).toBe('expired');
  });

  it('บอร์ดตอบช้ากว่า 5 นาที บอกว่าหมดเวลา ไม่นับเป็นสำเร็จ', () => {
    const { store, advance } = make();
    const { id } = store.enqueue('cam1', 'goto', '1', false);
    store.poll(front);
    advance(COMMAND_TTL_MS);
    expect(() => store.ack(front, id, { ok: true }, undefined)).toThrow(expect.objectContaining({ status: 409, code: 'COMMAND_EXPIRED' }));
    expect(store.list('cam1')[0].status).toBe('expired');
  });

  it('ขอภาพนิ่งแล้วบอร์ดตอบว่าสำเร็จโดยไม่มีภาพ ไม่รับ คำสั่งยังรอภาพอยู่', () => {
    const { store } = make();
    const { id } = store.enqueue('cam1', 'snapshot', '1', false);
    store.poll(front);
    expect(() => store.ack(front, id, { ok: true }, undefined)).toThrow(expect.objectContaining({ status: 400 }));
    expect(store.list('cam1')[0].status).toBe('delivered');
  });
});
