import { randomUUID } from 'node:crypto';
import { AppError } from '../common/app-error.js';
import type { CardRead, EnrollResult, FaceClient, FacePose } from '../face/face.client.js';
import type { LeaveOcrClient } from '../leave/leave-ocr.client.js';
import type { AppUser, UsersService } from '../users/users.service.js';
import type { CardLine } from './card-check.js';
import type { EnrollmentRepo, FaceRow } from './enrollment.repo.js';
import { EnrollmentService } from './enrollment.service.js';
import { PITCH_UP_SIGN, POSES, YAW_LEFT_SIGN, type Pose } from './pose-check.js';

// face_profiles + users + Storage ปลอมในหน่วยความจำ
class InMemoryEnrollmentRepo implements EnrollmentRepo {
  rows = new Map<string, Map<Pose, FaceRow>>();
  files = new Map<string, Buffer>();
  userIds = new Set<string>();
  // บัญชีที่ยืนยันบัตรแล้ว
  verified: string[] = [];
  pagesRead = 0;

  async listByUser(userId: string) {
    return [...(this.rows.get(userId)?.values() ?? [])];
  }
  async savePose(userId: string, row: FaceRow) {
    const poses = this.rows.get(userId) ?? new Map();
    poses.set(row.pose, row);
    this.rows.set(userId, poses);
  }
  async deleteByUser(userId: string, keep?: Pose) {
    const poses = this.rows.get(userId) ?? new Map<Pose, FaceRow>();
    const gone = [...poses.values()].filter((r) => r.pose !== keep);
    gone.forEach((r) => poses.delete(r.pose));
    if (!poses.size) this.rows.delete(userId);
    return gone.map((r) => r.imagePath);
  }
  async uploadImage(path: string, bytes: Buffer) {
    this.files.set(path, bytes);
  }
  async removeImages(paths: string[]) {
    paths.forEach((p) => this.files.delete(p));
  }
  async listImages(userId: string) {
    return [...this.files.keys()].filter((p) => p.startsWith(`${userId}/`));
  }
  async userExists(userId: string) {
    return this.userIds.has(userId);
  }
  async verifiedEmbeddings(excludeId: string, model: string, offset: number, limit: number) {
    this.pagesRead++;
    const ids = this.verified.filter((id) => id !== excludeId).slice(offset, offset + limit);
    const rows = ids.flatMap((id) => [...(this.rows.get(id)?.values() ?? [])]);
    return {
      users: ids.length,
      embeddings: rows.filter((r) => r.model === model).map((r) => r.embedding),
    };
  }
}

const student = (patch: Partial<AppUser> = {}): AppUser => ({
  id: randomUUID(),
  email: '66112106@dpu.ac.th',
  fullName: null,
  role: 'student',
  studentId: '66112106',
  pdpaConsentAt: '2026-10-21T00:00:00.000Z',
  identityVerifiedAt: '2026-10-23T03:00:00.000Z',
  ...patch,
});

async function rejection(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    const e = error as { getStatus(): number; code: string; message: string };
    return { status: e.getStatus(), code: e.code, message: e.message };
  }
  throw new Error('คาดว่าจะ throw แต่ไม่ throw');
}

function storeRow(repo: InMemoryEnrollmentRepo, userId: string, pose: Pose) {
  const imagePath = `${userId}/${pose}-old.jpg`;
  repo.files.set(imagePath, Buffer.from('x'));
  return repo.savePose(userId, { pose, imagePath, embedding: [1, 0], model: 'buffalo_l' });
}

// มุมที่ผ่านของแต่ละท่า สร้างจากทิศของผู้ใช้
const ANGLE: Record<Pose, FacePose> = {
  front: { pitch: 0, yaw: 0, roll: 0 },
  left: { pitch: 0, yaw: 25 * YAW_LEFT_SIGN, roll: 0 },
  right: { pitch: 0, yaw: -25 * YAW_LEFT_SIGN, roll: 0 },
  up: { pitch: 20 * PITCH_UP_SIGN, yaw: 0, roll: 0 },
  down: { pitch: -20 * PITCH_UP_SIGN, yaw: 0, roll: 0 },
};

// face service ปลอม: ตั้งผลครั้งถัดไปได้ ค่าเริ่มต้นคือหน้าคนเดียวกับ storeRow ([1, 0])
// บรรทัดจากบัตรจริงตอนวัด (เฉพาะที่ใช้ตรวจ)
const CARD_LINES = [
  { text: '66112106', score: 1 },
  { text: 'System Generate Date : 23-10-2569', score: 0.98 },
  { text: 'OFFICIAL STUDENT VIRTUAL ID', score: 0.99 },
];
const NOW = new Date('2026-10-23T03:00:00Z');

class FakeFace {
  next: Partial<EnrollResult> | Error = {};
  calls = 0;
  // หน้าในบัตรเป็นคนเดียวกับรูปที่ enroll คืนค่าเริ่มต้น ([0.9, 0.1])
  // lines = ตัวหนังสือที่ OCR service (ของปลอมใน setup) อ่านได้จากบัตรใบเดียวกัน
  card: CardRead & { lines: CardLine[] } = {
    lines: CARD_LINES,
    faces: [{ bbox: [0, 0, 120, 140], detScore: 0.9, embedding: [1, 0], pose: null }],
  };
  cardCalls = 0;
  async readCard(): Promise<CardRead> {
    this.cardCalls++;
    return { faces: this.card.faces };
  }
  async enroll(): Promise<EnrollResult> {
    this.calls++;
    if (this.next instanceof Error) throw this.next;
    return {
      embedding: [0.9, 0.1],
      bbox: [0, 0, 200, 200],
      detScore: 0.9,
      pose: ANGLE.front,
      sharpness: 100,
      model: 'buffalo_l',
      ...this.next,
    };
  }
}

const png = () => {
  const buffer = Buffer.alloc(100, 1);
  buffer.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return { buffer, mimetype: 'image/png', size: 100 };
};

// ขึ้นต้นด้วยไบต์ของ JPEG จริง เนื้อที่เหลือไม่สำคัญเพราะ face service เป็นของปลอม
const jpeg = (size = 1000) => {
  const buffer = Buffer.alloc(size, 1);
  buffer.set([0xff, 0xd8, 0xff]);
  return { buffer, mimetype: 'image/jpeg', size };
};

function setup() {
  const repo = new InMemoryEnrollmentRepo();
  const face = new FakeFace();
  const consented: string[] = [];
  const withdrawn: string[] = [];
  const identities: [string, number | null][] = [];
  const studyInfos: unknown[] = [];
  const users = {
    setIdentity: async (userId: string, score: number | null, info?: unknown) => {
      identities.push([userId, score]);
      studyInfos.push(info);
    },
    setConsent: async (userId: string) => {
      consented.push(userId);
      return student({ id: userId });
    },
    clearConsent: async (userId: string) => {
      withdrawn.push(userId);
    },
  } as unknown as UsersService;
  const ocr = {
    calls: 0,
    readCard: async () => {
      ocr.calls++;
      return { lines: face.card.lines };
    },
  };
  const service = new EnrollmentService(
    repo,
    users,
    face as unknown as FaceClient,
    ocr as unknown as LeaveOcrClient,
    () => NOW,
    { matchAcceptMin: 0.5 },
  );
  return { repo, face, ocr, consented, withdrawn, identities, studyInfos, service };
}

describe('EnrollmentService.consent', () => {
  it('บัญชีที่ไม่มีรหัสนักศึกษาได้ 403 NOT_A_STUDENT', async () => {
    const { service, consented } = setup();
    const teacher = student({ role: 'teacher', studentId: null, pdpaConsentAt: null });
    expect(await rejection(service.consent(teacher))).toMatchObject({
      status: 403,
      code: 'NOT_A_STUDENT',
    });
    expect(consented).toEqual([]);
  });

  it('นักศึกษายินยอมได้', async () => {
    const { service, consented } = setup();
    const me = student({ pdpaConsentAt: null });
    await service.consent(me);
    expect(consented).toEqual([me.id]);
  });
});

describe('EnrollmentService.status', () => {
  it('ยังไม่มีท่าไหนเลย', async () => {
    const { service } = setup();
    expect(await service.status(student())).toEqual({ done: [], complete: false, verified: true });
  });

  it('เรียงท่าตามลำดับ POSES ไม่ใช่ลำดับที่ถ่าย', async () => {
    const { service, repo } = setup();
    const me = student();
    await storeRow(repo, me.id, 'left');
    await storeRow(repo, me.id, 'front');
    expect(await service.status(me)).toEqual({
      done: ['front', 'left'],
      complete: false,
      verified: true,
    });
  });

  it('ครบ 5 ท่าแล้ว complete', async () => {
    const { service, repo } = setup();
    const me = student();
    for (const pose of POSES) await storeRow(repo, me.id, pose);
    expect(await service.status(me)).toEqual({ done: [...POSES], complete: true, verified: true });
  });

  it('ครบ 5 ท่าแต่ยังไม่ยืนยันบัตร ไม่นับว่าลงทะเบียนแล้ว', async () => {
    const { service, repo } = setup();
    const me = student({ identityVerifiedAt: null });
    for (const pose of POSES) await storeRow(repo, me.id, pose);
    expect(await service.status(me)).toEqual({
      done: [...POSES],
      complete: false,
      verified: false,
    });
  });

  it('บัญชีที่ไม่มีรหัสนักศึกษาได้ 403', async () => {
    const { service } = setup();
    expect(await rejection(service.status(student({ studentId: null })))).toMatchObject({
      code: 'NOT_A_STUDENT',
    });
  });
});

describe('EnrollmentService.reset', () => {
  it('ลบทุกท่าและไฟล์รูป', async () => {
    const { service, repo } = setup();
    const me = student();
    repo.userIds.add(me.id);
    await storeRow(repo, me.id, 'front');
    await storeRow(repo, me.id, 'left');

    await service.reset(me.id);

    expect(await repo.listByUser(me.id)).toEqual([]);
    expect(repo.files.size).toBe(0);
  });

  it('ยังไม่เคยลงทะเบียนก็รีเซ็ตได้', async () => {
    const { service, repo } = setup();
    const id = randomUUID();
    repo.userIds.add(id);
    await expect(service.reset(id)).resolves.toBeUndefined();
  });

  it('ลบไฟล์ที่ไม่มีแถวชี้ถึงด้วย แต่ไม่แตะโฟลเดอร์คนอื่น', async () => {
    const { service, repo } = setup();
    const me = student();
    const other = randomUUID();
    repo.userIds.add(me.id);
    await storeRow(repo, me.id, 'front');
    repo.files.set(`${me.id}/left-orphan.jpg`, Buffer.from('x'));
    repo.files.set(`${other}/front-x.jpg`, Buffer.from('x'));

    await service.reset(me.id);

    expect([...repo.files.keys()]).toEqual([`${other}/front-x.jpg`]);
  });

  it('ลบไฟล์ไม่สำเร็จได้ 503 กดรีเซ็ตซ้ำแล้วไฟล์หายครบ', async () => {
    const { service, repo } = setup();
    const me = student();
    repo.userIds.add(me.id);
    await storeRow(repo, me.id, 'front');
    const remove = repo.removeImages.bind(repo);
    repo.removeImages = async () => {
      throw new Error('storage down');
    };
    expect(await rejection(service.reset(me.id))).toMatchObject({
      status: 503,
      code: 'FACE_IMAGES_LEFT',
    });
    expect(await repo.listByUser(me.id)).toEqual([]);

    repo.removeImages = remove;
    await service.reset(me.id);
    expect(repo.files.size).toBe(0);
  });

  it('รีเซ็ตธรรมดาไม่ล้างความยินยอม ส่ง withdraw ถึงล้าง แต่ล้างการยืนยันบัตรทุกครั้ง', async () => {
    const { service, repo, withdrawn, identities } = setup();
    const me = student();
    repo.userIds.add(me.id);
    await service.reset(me.id);
    expect(withdrawn).toEqual([]);
    expect(identities).toEqual([[me.id, null]]);
    await service.reset(me.id, { withdraw: true });
    expect(withdrawn).toEqual([me.id]);
  });

  it.each(['not-a-uuid', randomUUID()])('ไม่มีผู้ใช้ %s ได้ 404 USER_NOT_FOUND', async (id) => {
    const { service } = setup();
    expect(await rejection(service.reset(id))).toMatchObject({
      status: 404,
      code: 'USER_NOT_FOUND',
    });
  });
});

describe('EnrollmentService.verifyIdentity', () => {
  const unverified = (patch: Partial<AppUser> = {}) =>
    student({ identityVerifiedAt: null, ...patch });

  it('ยืนยันผ่านแล้วเก็บคณะและสาขาจากบัตร อ่านไม่เจอก็ยังผ่าน', async () => {
    const { service, face, studyInfos } = setup();
    await service.verifyIdentity(unverified(), png(), jpeg());
    expect(studyInfos).toEqual([{ fullName: null, faculty: null, major: null }]);

    const other = setup();
    other.face.card = {
      ...other.face.card,
      lines: [
        ...face.card.lines,
        { text: 'วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี', score: 0.99 },
        { text: 'สาขาวิชาวิศวกรรมคอมพิวเตอร์', score: 1 },
      ],
    };
    await other.service.verifyIdentity(unverified(), png(), jpeg());
    expect(other.studyInfos).toEqual([
      {
        fullName: null,
        faculty: 'วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี',
        major: 'สาขาวิชาวิศวกรรมคอมพิวเตอร์',
      },
    ]);
  });

  it('บัตรอังกฤษผ่าน แต่ไม่เอาชื่อบนบัตรไปทับชื่อในบัญชี', async () => {
    const save = async (fullName: string | null) => {
      const { service, face, studyInfos } = setup();
      const me = unverified({ fullName });
      face.card = {
        ...face.card,
        lines: [
          me.studentId!,
          'Somchai Jaidee',
          'Undergraduate Studying 1/2026',
          'College of Engineering and Technology',
          'Program in Computer Engineering',
          'Issue Card: 27/05/2023',
        ].map((text) => ({ text, score: null })),
      };
      expect(await rejection(service.verifyIdentity(me, png(), jpeg()))).toMatchObject({ code: 'CARD_DATE_MISSING' });
      expect(await rejection(service.verifyIdentity(me, png(), jpeg(), '2026-10-22'))).toMatchObject({ code: 'CARD_NOT_TODAY' });
      expect(studyInfos).toEqual([]);
      await service.verifyIdentity(me, png(), jpeg(), '2026-10-23');
      return studyInfos;
    };
    const study = { faculty: 'College of Engineering and Technology', major: 'Program in Computer Engineering' };
    for (const name of [null, 'Somying Rakdee', 'สมชาย ใจดี']) expect(await save(name)).toEqual([{ fullName: null, ...study }]);
  });

  it('บัตรของตัวเอง หน้าตรงกับบัตร ผ่าน บันทึกหน้าตรงและคะแนน', async () => {
    const { service, repo, identities } = setup();
    const me = unverified();
    expect(await service.verifyIdentity(me, png(), jpeg())).toEqual({
      done: ['front'],
      complete: false,
      verified: true,
    });
    const [row] = await repo.listByUser(me.id);
    expect(row.pose).toBe('front');
    expect(identities).toHaveLength(1);
    expect(identities[0][0]).toBe(me.id);
    expect(identities[0][1]).toBeGreaterThanOrEqual(0.36);
    // เก็บแค่รูปหน้า ไม่มีภาพบัตร
    expect([...repo.files.keys()]).toEqual([row.imagePath]);
  });

  it('หน้าตรงกับบัญชีอื่นที่ยืนยันแล้ว ได้ 409 FACE_ALREADY_ENROLLED ไม่บันทึกอะไร', async () => {
    const { service, repo, identities } = setup();
    const owner = randomUUID();
    await storeRow(repo, owner, 'front');
    repo.verified.push(owner);
    const me = unverified();
    expect(await rejection(service.verifyIdentity(me, png(), jpeg()))).toMatchObject({
      status: 409,
      code: 'FACE_ALREADY_ENROLLED',
      message: 'หน้านี้ลงทะเบียนในบัญชีอื่นแล้ว ติดต่อผู้ดูแลระบบ',
    });
    expect(await repo.listByUser(me.id)).toEqual([]);
    expect(identities).toEqual([]);
  });

  it('บัญชีอื่นที่ยังไม่ยืนยัน หรือคนละโมเดล หรือคนละหน้า ไม่นับ', async () => {
    const { service, repo, identities } = setup();
    await storeRow(repo, randomUUID(), 'front');
    const otherModel = randomUUID();
    await repo.savePose(otherModel, { pose: 'front', imagePath: 'x', embedding: [1, 0], model: 'other' });
    const different = randomUUID();
    await repo.savePose(different, { pose: 'front', imagePath: 'y', embedding: [0, 1], model: 'buffalo_l' });
    repo.verified.push(otherModel, different);
    await service.verifyIdentity(unverified(), png(), jpeg());
    expect(identities).toHaveLength(1);
  });

  it('หาในทุกหน้าของบัญชีอื่น', async () => {
    const { service, repo } = setup();
    for (let i = 0; i < 120; i++) repo.verified.push(randomUUID());
    const owner = randomUUID();
    await storeRow(repo, owner, 'front');
    repo.verified.push(owner);
    expect(await rejection(service.verifyIdentity(unverified(), png(), jpeg()))).toMatchObject({
      code: 'FACE_ALREADY_ENROLLED',
    });
    expect(repo.pagesRead).toBe(3);
  });

  it('ล้างท่าเก่าที่ถ่ายไว้ก่อนยืนยัน แล้วเริ่มจากหน้าตรงใหม่', async () => {
    const { service, repo } = setup();
    const me = unverified();
    for (const pose of POSES) await storeRow(repo, me.id, pose);
    const status = await service.verifyIdentity(me, png(), jpeg());
    expect(status.done).toEqual(['front']);
    expect(repo.files.size).toBe(1);
  });

  it('ยังไม่ยินยอม ได้ 403 ก่อนเรียก face service', async () => {
    const { service, face } = setup();
    const err = await rejection(
      service.verifyIdentity(unverified({ pdpaConsentAt: null }), png(), jpeg()),
    );
    expect(err).toMatchObject({ status: 403, code: 'CONSENT_REQUIRED' });
    expect(face.cardCalls + face.calls).toBe(0);
  });

  it('ไม่มีรหัสนักศึกษา ได้ 403 NOT_A_STUDENT', async () => {
    const { service } = setup();
    const err = await rejection(
      service.verifyIdentity(unverified({ studentId: null }), png(), jpeg()),
    );
    expect(err).toMatchObject({ status: 403, code: 'NOT_A_STUDENT' });
  });

  it.each([
    ['card', undefined, jpeg()],
    ['face', png(), undefined],
  ])('ไม่แนบ %s ได้ 400 IMAGE_REQUIRED', async (_name, card, file) => {
    const { service } = setup();
    expect(await rejection(service.verifyIdentity(unverified(), card, file))).toMatchObject({
      status: 400,
      code: 'IMAGE_REQUIRED',
    });
  });

  it('ไฟล์บัตรไม่ใช่รูป ได้ 400 CARD_INVALID', async () => {
    const { service, face } = setup();
    const pdf = { buffer: Buffer.from('%PDF-1.7'), mimetype: 'application/pdf', size: 8 };
    expect(await rejection(service.verifyIdentity(unverified(), pdf, jpeg()))).toMatchObject({
      status: 400,
      code: 'CARD_INVALID',
    });
    expect(face.cardCalls).toBe(0);
  });

  it.each([
    ['CARD_NOT_YOURS', [{ text: '66112126', score: 1 }, ...CARD_LINES.slice(1)]],
    [
      'CARD_NOT_TODAY',
      [CARD_LINES[0], { text: 'System Generate Date : 22-10-2569', score: 0.98 }, CARD_LINES[2]],
    ],
    ['CARD_UNREADABLE', CARD_LINES.slice(0, 2)],
  ])('บัตรไม่ผ่าน ได้ 422 %s และไม่เก็บอะไร', async (code, lines) => {
    const { service, face, repo, identities } = setup();
    face.card = { ...face.card, lines };
    expect(await rejection(service.verifyIdentity(unverified(), png(), jpeg()))).toMatchObject({
      status: 422,
      code,
    });
    expect(repo.files.size).toBe(0);
    expect(identities).toEqual([]);
  });

  it('หน้าสดยังไม่ผ่าน ไม่ต้องอ่านบัตร', async () => {
    const { service, face, ocr } = setup();
    face.next = { pose: ANGLE.left };
    expect(await rejection(service.verifyIdentity(unverified(), png(), jpeg()))).toMatchObject({
      code: 'WRONG_POSE',
    });
    expect(face.cardCalls).toBe(0);
    expect(ocr.calls).toBe(0);
  });

  it('อ่านตัวหนังสือบนบัตรจาก OCR service แม้ไม่มีคะแนนความมั่นใจ', async () => {
    const { service, face, ocr, identities } = setup();
    face.card = { ...face.card, lines: face.card.lines.map((l) => ({ ...l, score: null })) };
    await service.verifyIdentity(unverified(), png(), jpeg());
    expect(ocr.calls).toBe(1);
    expect(identities).toHaveLength(1);
  });

  it('OCR service อ่านไฟล์บัตรไม่ได้ ได้ 400 CARD_INVALID', async () => {
    const { service, ocr } = setup();
    ocr.readCard = async () => {
      throw new AppError(400, 'INVALID_EVIDENCE', 'อ่านไฟล์ไม่ได้');
    };
    expect(await rejection(service.verifyIdentity(unverified(), png(), jpeg()))).toMatchObject({
      status: 400,
      code: 'CARD_INVALID',
    });
  });

  it('OCR service ไม่พร้อม ส่ง 503 ต่อ', async () => {
    const { service, ocr } = setup();
    ocr.readCard = async () => {
      throw new AppError(503, 'CARD_OCR_UNAVAILABLE', 'อ่านบัตรไม่ได้ตอนนี้ ลองใหม่อีกครั้ง');
    };
    expect(await rejection(service.verifyIdentity(unverified(), png(), jpeg()))).toMatchObject({
      status: 503,
      code: 'CARD_OCR_UNAVAILABLE',
    });
  });

  it('face service อ่านไฟล์บัตรไม่ได้ ได้ 400 CARD_INVALID', async () => {
    const { service, face } = setup();
    face.readCard = async () => {
      throw new AppError(413, 'IMAGE_TOO_LARGE', 'รูปใหญ่เกิน 5 MB');
    };
    expect(await rejection(service.verifyIdentity(unverified(), png(), jpeg()))).toMatchObject({
      status: 400,
      code: 'CARD_INVALID',
    });
  });

  it('ยืนยันใหม่แล้วบันทึกหน้าตรงไม่สำเร็จ ท่าเดิมยังอยู่ครบ', async () => {
    const { service, repo } = setup();
    const me = unverified();
    for (const pose of POSES) await storeRow(repo, me.id, pose);
    repo.uploadImage = async () => {
      throw new AppError(503, 'DB_UNAVAILABLE', 'เชื่อมต่อฐานข้อมูลไม่ได้ ลองใหม่อีกครั้ง');
    };
    expect(await rejection(service.verifyIdentity(me, png(), jpeg()))).toMatchObject({
      status: 503,
    });
    expect((await repo.listByUser(me.id)).length).toBe(5);
    expect(repo.files.size).toBe(5);
  });

  it('บัตรไม่มีหน้า ได้ 422 CARD_NO_FACE', async () => {
    const { service, face } = setup();
    face.card = { ...face.card, faces: [] };
    expect(await rejection(service.verifyIdentity(unverified(), png(), jpeg()))).toMatchObject({
      status: 422,
      code: 'CARD_NO_FACE',
    });
  });

  it('ภาพบัตรมีหลายหน้า ได้ 422 CARD_MULTIPLE_FACES', async () => {
    const { service, face } = setup();
    const [own] = face.card.faces;
    face.card = { ...face.card, faces: [own, { ...own, embedding: [0, 1] }] };
    expect(await rejection(service.verifyIdentity(unverified(), png(), jpeg()))).toMatchObject({
      status: 422,
      code: 'CARD_MULTIPLE_FACES',
    });
  });

  it('หน้าสดไม่ตรงกับบัตร ได้ 422 FACE_NOT_MATCH_CARD ท่าเก่ายังอยู่', async () => {
    const { service, face, repo, identities } = setup();
    const me = unverified();
    await storeRow(repo, me.id, 'front');
    face.next = { embedding: [0, 1] };
    expect(await rejection(service.verifyIdentity(me, png(), jpeg()))).toMatchObject({
      status: 422,
      code: 'FACE_NOT_MATCH_CARD',
    });
    expect([...repo.files.keys()]).toEqual([`${me.id}/front-old.jpg`]);
    expect(identities).toEqual([]);
  });

  it('รูปหน้าสดไม่ใช่หน้าตรง ได้ 422 WRONG_POSE', async () => {
    const { service, face } = setup();
    face.next = { pose: ANGLE.left };
    expect(await rejection(service.verifyIdentity(unverified(), png(), jpeg()))).toMatchObject({
      status: 422,
      code: 'WRONG_POSE',
    });
  });

  it('ยืนยันแล้วและครบทุกท่า ได้ 409 ALREADY_ENROLLED', async () => {
    const { service, repo } = setup();
    const me = student();
    for (const pose of POSES) await storeRow(repo, me.id, pose);
    expect(await rejection(service.verifyIdentity(me, png(), jpeg()))).toMatchObject({
      status: 409,
      code: 'ALREADY_ENROLLED',
    });
  });
});

describe('EnrollmentService.savePose', () => {
  // ถ่ายท่านี้ให้ผ่าน (ตั้งมุมให้ตรงท่า)
  async function shoot(service: EnrollmentService, face: FakeFace, me: AppUser, pose: Pose) {
    face.next = { pose: ANGLE[pose] };
    return service.savePose(me, pose, jpeg());
  }

  // คนที่ยืนยันบัตรแล้ว มีหน้าตรงอยู่แล้ว
  async function verified(repo: InMemoryEnrollmentRepo, patch: Partial<AppUser> = {}) {
    const me = student(patch);
    await storeRow(repo, me.id, 'front');
    return me;
  }

  // ทุกกรณีที่ไม่ผ่านต้องไม่มีแถวหรือไฟล์ใหม่
  async function expectNothingStored(repo: InMemoryEnrollmentRepo, me: AppUser, files: number) {
    expect(repo.files.size).toBe(files);
    expect((await repo.listByUser(me.id)).length).toBe(files);
  }

  it('ถ่ายท่าหันซ้ายสำเร็จ', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    expect(await shoot(service, face, me, 'left')).toEqual({
      done: ['front', 'left'],
      complete: false,
      verified: true,
    });
    expect([...repo.files.keys()].some((p) => /\/left-[0-9a-f-]{36}\.jpg$/.test(p))).toBe(true);
  });

  it('ครบ 5 ท่าแล้ว complete และส่งอีกได้ 409 ALREADY_ENROLLED', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    let status;
    for (const pose of POSES.slice(1)) status = await shoot(service, face, me, pose);
    expect(status).toEqual({ done: [...POSES], complete: true, verified: true });

    expect(await rejection(shoot(service, face, me, 'left'))).toMatchObject({
      status: 409,
      code: 'ALREADY_ENROLLED',
    });
    expect(repo.files.size).toBe(5);
  });

  it('เก็บรูปครอปหน้าจาก face service แทนรูปเต็ม', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    const crop = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
    face.next = { pose: ANGLE.left, crop: crop.toString('base64') };
    await service.savePose(me, 'left', png());
    const left = (await repo.listByUser(me.id)).find((r) => r.pose === 'left')!;
    expect(left.imagePath).toMatch(/\.jpg$/);
    expect(repo.files.get(left.imagePath)).toEqual(crop);
  });

  it('ถ่ายท่าเดิมซ้ำ แทนที่แถวเดิมและลบไฟล์เก่า', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    await storeRow(repo, me.id, 'left');

    await shoot(service, face, me, 'left');

    const rows = await repo.listByUser(me.id);
    expect(rows.filter((r) => r.pose === 'left')).toHaveLength(1);
    expect(repo.files.has(`${me.id}/left-old.jpg`)).toBe(false);
    expect(repo.files.size).toBe(2);
  });

  it('ถ่ายหน้าตรงทางนี้ไม่ได้ ได้ 409 IDENTITY_REQUIRED แม้ยืนยันแล้ว', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    face.next = { embedding: [0, 1] };
    expect(await rejection(service.savePose(me, 'front', jpeg()))).toMatchObject({
      status: 409,
      code: 'IDENTITY_REQUIRED',
    });
    expect(face.calls).toBe(0);
    expect(repo.files.has(`${me.id}/front-old.jpg`)).toBe(true);
  });

  it('ยังไม่ยืนยันบัตร ถ่ายท่าอื่นไม่ได้ ได้ 409 IDENTITY_REQUIRED', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo, { identityVerifiedAt: null });
    expect(await rejection(shoot(service, face, me, 'left'))).toMatchObject({
      status: 409,
      code: 'IDENTITY_REQUIRED',
    });
    await expectNothingStored(repo, me, 1);
  });

  it('ไม่มีรหัสนักศึกษาได้ 403 NOT_A_STUDENT', async () => {
    const { service, face } = setup();
    const err = await rejection(service.savePose(student({ studentId: null }), 'left', jpeg()));
    expect(err).toMatchObject({ status: 403, code: 'NOT_A_STUDENT' });
    expect(face.calls).toBe(0);
  });

  it('ยังไม่ยินยอมได้ 403 CONSENT_REQUIRED', async () => {
    const { service, repo } = setup();
    const me = await verified(repo, { pdpaConsentAt: null });
    expect(await rejection(service.savePose(me, 'left', jpeg()))).toMatchObject({
      status: 403,
      code: 'CONSENT_REQUIRED',
    });
    await expectNothingStored(repo, me, 1);
  });

  it('ชื่อท่าที่ไม่มีได้ 404', async () => {
    const { service } = setup();
    expect(await rejection(service.savePose(student(), 'side', jpeg()))).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });

  it('ยืนยันแล้วแต่ไม่มีหน้าตรง ได้ 409 IDENTITY_REQUIRED', async () => {
    const { service, face, repo } = setup();
    const me = student();
    expect(await rejection(shoot(service, face, me, 'left'))).toMatchObject({
      status: 409,
      code: 'IDENTITY_REQUIRED',
    });
    await expectNothingStored(repo, me, 0);
  });

  it('ไม่แนบไฟล์ได้ 400 IMAGE_REQUIRED', async () => {
    const { service, repo } = setup();
    const me = await verified(repo);
    expect(await rejection(service.savePose(me, 'left', undefined))).toMatchObject({
      status: 400,
      code: 'IMAGE_REQUIRED',
    });
  });

  it.each(['image/heic', 'image/gif', 'application/pdf'])(
    'ไฟล์ %s ได้ 400 UNSUPPORTED_IMAGE',
    async (mimetype) => {
      const { service, face, repo } = setup();
      const me = await verified(repo);
      const err = await rejection(service.savePose(me, 'left', { ...jpeg(), mimetype }));
      expect(err).toMatchObject({ status: 400, code: 'UNSUPPORTED_IMAGE' });
      expect(face.calls).toBe(0);
    },
  );

  it('บอกว่าเป็น JPEG แต่เนื้อไฟล์ไม่ใช่ ได้ 400 UNSUPPORTED_IMAGE', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    const fake = { buffer: Buffer.from('GIF89a........'), mimetype: 'image/jpeg', size: 14 };
    const err = await rejection(service.savePose(me, 'left', fake));
    expect(err).toMatchObject({ status: 400, code: 'UNSUPPORTED_IMAGE' });
    expect(face.calls).toBe(0);
  });

  it('PNG จริงผ่าน', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    const buffer = Buffer.alloc(100, 1);
    buffer.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    face.next = { pose: ANGLE.left };
    const status = await service.savePose(me, 'left', { buffer, mimetype: 'image/png', size: 100 });
    expect(status.done).toEqual(['front', 'left']);
  });

  it('เปลี่ยนโมเดลแล้ว ล้างทุกท่าและการยืนยัน ได้ 409 IDENTITY_REQUIRED', async () => {
    const { service, face, repo, identities } = setup();
    const me = await verified(repo);
    await storeRow(repo, me.id, 'left');
    face.next = { pose: ANGLE.right, model: 'new_model' };

    expect(await rejection(service.savePose(me, 'right', jpeg()))).toMatchObject({
      status: 409,
      code: 'IDENTITY_REQUIRED',
    });
    expect(await repo.listByUser(me.id)).toEqual([]);
    expect(repo.files.size).toBe(0);
    expect(identities).toEqual([[me.id, null]]);
  });

  it('ส่ง error ที่ผู้ใช้แก้ได้จาก face service ต่อตามเดิม', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    face.next = new AppError(422, 'MULTIPLE_FACES', 'มีหลายคนในรูป ถ่ายให้มีแค่คนเดียว');
    expect(await rejection(service.savePose(me, 'left', jpeg()))).toMatchObject({
      status: 422,
      code: 'MULTIPLE_FACES',
    });
    await expectNothingStored(repo, me, 1);
  });

  it('face service ไม่คืนมุมหน้าได้ 503', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    face.next = { pose: null };
    expect(await rejection(service.savePose(me, 'left', jpeg()))).toMatchObject({
      status: 503,
      code: 'FACE_SERVICE_UNAVAILABLE',
    });
  });

  it('ท่าไม่ตรงได้ 422 WRONG_POSE พร้อมคำบอก', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    face.next = { pose: ANGLE.right };
    expect(await rejection(service.savePose(me, 'left', jpeg()))).toEqual({
      status: 422,
      code: 'WRONG_POSE',
      message: 'หันซ้ายอีกนิด',
    });
    await expectNothingStored(repo, me, 1);
  });

  it('คนละคนกับหน้าตรงได้ 422 NOT_SAME_PERSON', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    face.next = { pose: ANGLE.left, embedding: [0, 1] };
    expect(await rejection(service.savePose(me, 'left', jpeg()))).toMatchObject({
      status: 422,
      code: 'NOT_SAME_PERSON',
    });
    await expectNothingStored(repo, me, 1);
  });

  it('บันทึกแถวไม่สำเร็จ ลบไฟล์ใหม่ทิ้ง ไฟล์เก่ายังอยู่ ได้ 503', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    await storeRow(repo, me.id, 'left');
    repo.savePose = async () => {
      throw new AppError(503, 'DB_UNAVAILABLE', 'เชื่อมต่อฐานข้อมูลไม่ได้ ลองใหม่อีกครั้ง');
    };
    expect(await rejection(shoot(service, face, me, 'left'))).toMatchObject({
      status: 503,
      code: 'DB_UNAVAILABLE',
    });
    expect([...repo.files.keys()].sort()).toEqual(
      [`${me.id}/front-old.jpg`, `${me.id}/left-old.jpg`].sort(),
    );
  });

  it('อัปโหลดไฟล์ไม่สำเร็จ ไม่บันทึกแถว', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    repo.uploadImage = async () => {
      throw new AppError(503, 'DB_UNAVAILABLE', 'เชื่อมต่อฐานข้อมูลไม่ได้ ลองใหม่อีกครั้ง');
    };
    expect(await rejection(shoot(service, face, me, 'left'))).toMatchObject({ status: 503 });
    expect((await repo.listByUser(me.id)).map((r) => r.pose)).toEqual(['front']);
  });

  it('ลบไฟล์เก่าไม่สำเร็จก็ยังนับว่าถ่ายผ่าน', async () => {
    const { service, face, repo } = setup();
    const me = await verified(repo);
    await storeRow(repo, me.id, 'left');
    repo.removeImages = async () => {
      throw new Error('storage down');
    };
    expect(await shoot(service, face, me, 'left')).toEqual({
      done: ['front', 'left'],
      complete: false,
      verified: true,
    });
  });
});

describe('บัญชีอื่นพอดีหนึ่งหน้า', () => {
  it('ถามหน้าถัดไปด้วย แล้วหยุดเมื่อหมด', async () => {
    const { service, repo, identities } = setup();
    for (let i = 0; i < 50; i++) repo.verified.push(randomUUID());
    await service.verifyIdentity(student({ identityVerifiedAt: null }), png(), jpeg());
    expect(repo.pagesRead).toBe(2);
    expect(identities).toHaveLength(1);
  });

  it('แนบแค่บัตรหรือแค่รูปหน้า ไม่รับ และไม่ส่งไปอ่าน', async () => {
    const { service, face, ocr } = setup();
    const me = student({ identityVerifiedAt: null });
    for (const [card, photo] of [[png(), undefined], [undefined, jpeg()], [undefined, undefined]] as const)
      expect(await rejection(service.verifyIdentity(me, card, photo))).toMatchObject({ status: 400, code: 'IMAGE_REQUIRED' });
    expect([face.calls, ocr.calls]).toEqual([0, 0]);
  });
});
