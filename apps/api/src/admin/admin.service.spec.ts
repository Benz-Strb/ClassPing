import type { AdminRepo, AdminUser, CameraView, RoomView } from './admin.repo.js';
import type { AppConfig } from '../config/config.js';
import { AdminService } from './admin.service.js';

function fakeRepo() {
  const users: AdminUser[] = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      email: '66112106@dpu.ac.th',
      fullName: 'นักศึกษา ทดสอบ',
      role: 'student',
      studentId: '66112106',
      hasFace: true,
    },
  ];
  const rooms: RoomView[] = [{ id: '22222222-2222-4222-8222-222222222222', name: 'ห้อง 101' }];
  const cameras: CameraView[] = [];
  const repo: AdminRepo = {
    listVideoViews: async () => [],
    listUsers: async () => users,
    countTaughtCourses: async () => 0,
    updateUserRole: async (id, role) => {
      const user = users.find((item) => item.id === id);
      if (!user) return null;
      user.role = role;
      return user;
    },
    listRooms: async () => rooms,
    importRooms: async names => {
      const added = names.map(name => ({ name, id: name }));
      rooms.push(...added);
      return added;
    },
    createRoom: async (name) => {
      const room = { id: '33333333-3333-4333-8333-333333333333', name };
      rooms.push(room);
      return room;
    },
    findRoom: async (id) => rooms.find((room) => room.id === id) ?? null,
    listCameras: async () => cameras,
    findUser: async (id) => users.find((item) => item.id === id) ?? null,
    saveCameraToken: async (roomId) => ({
      id: '44444444-4444-4444-8444-444444444444',
      roomId,
    }),
    findCameraId: async () => null,
    setCameraKind: async () => undefined,
    replaceZones: async () => undefined,
  };
  return { repo, users, rooms };
}

describe('AdminService', () => {
  it('คืนรายชื่อผู้ใช้พร้อม role และสถานะลงทะเบียนใบหน้า', async () => {
    const { repo } = fakeRepo();
    await expect(new AdminService(repo).listUsers()).resolves.toEqual([
      expect.objectContaining({ role: 'student', hasFace: true }),
    ]);
  });

  it('เปลี่ยน role เฉพาะค่าที่อนุญาต', async () => {
    const { repo } = fakeRepo();
    const service = new AdminService(repo);
    await expect(
      service.changeRole('11111111-1111-4111-8111-111111111111', {
        role: 'teacher',
      }),
    ).resolves.toMatchObject({ role: 'teacher' });
    await expect(
      service.changeRole('11111111-1111-4111-8111-111111111111', {
        role: 'owner',
      }),
    ).rejects.toMatchObject({ status: 400, code: 'BAD_REQUEST' });
  });

  it.each(['student', 'admin'])('ปฏิเสธการเปลี่ยนผู้สอนที่ยังมีวิชาเป็น %s', async (role) => {
    const { repo, users } = fakeRepo();
    users[0].role = 'teacher';
    repo.countTaughtCourses = async () => 2;
    await expect(new AdminService(repo).changeRole(users[0].id, { role }))
      .rejects.toMatchObject({ status: 409, code: 'TEACHER_HAS_COURSES' });
    expect(users[0].role).toBe('teacher');
  });

  it('เปลี่ยน role ของ id ที่ไม่มีอยู่ได้ USER_NOT_FOUND', async () => {
    const { repo } = fakeRepo();
    await expect(
      new AdminService(repo).changeRole('99999999-9999-4999-8999-999999999999', {
        role: 'teacher',
      }),
    ).rejects.toMatchObject({ status: 404, code: 'USER_NOT_FOUND' });
  });

  it('imports room numbers once, preserving letters and leading zeroes', async () => {
    const { repo } = fakeRepo();
    const service = new AdminService(repo);
    const names = [' 213A ', '213a', '001', '1C', 'ห้อง 101'];
    const result = await service.importRooms({ names });
    expect(result.added.map(room => room.name)).toEqual(['213A', '001', '1C']);
    expect(result.skipped).toBe(2);
    expect(await service.importRooms({ names })).toEqual({ added: [], skipped: 5 });
  });

  it('validates the entire room batch before inserting', async () => {
    const { repo } = fakeRepo();
    const service = new AdminService(repo);
    await expect(service.importRooms({ names: ['213B', ' '] })).rejects.toMatchObject({ status: 400 });
    expect(await service.listRooms()).toHaveLength(1);
  });

  it('เพิ่มห้องโดยตัดช่องว่าง และไม่รับชื่อว่าง', async () => {
    const { repo } = fakeRepo();
    const service = new AdminService(repo);
    await expect(service.createRoom({ name: '  ห้อง 202  ' })).resolves.toMatchObject({
      name: 'ห้อง 202',
    });
    await expect(service.createRoom({ name: '   ' })).rejects.toMatchObject({
      status: 400,
      code: 'BAD_REQUEST',
    });
  });

  it('สร้าง token ใหม่ เก็บเฉพาะ hash และคืน token จริงเพียงครั้งเดียว', async () => {
    const { repo } = fakeRepo();
    let savedHash = '';
    repo.saveCameraToken = async (roomId, tokenHash) => {
      savedHash = tokenHash;
      return { id: '44444444-4444-4444-8444-444444444444', roomId };
    };
    const result = await new AdminService(repo).createCameraToken(
      '22222222-2222-4222-8222-222222222222',
    );
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(savedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(savedHash).not.toBe(result.token);
  });

  it('ออก token กล้องประตูได้ และไม่ระบุชนิดคือกล้องหน้าห้อง', async () => {
    const { repo } = fakeRepo();
    const kinds: string[] = [];
    repo.saveCameraToken = async (roomId, _hash, kind) => {
      kinds.push(kind);
      return { id: '44444444-4444-4444-8444-444444444444', roomId };
    };
    const service = new AdminService(repo);
    const room = '22222222-2222-4222-8222-222222222222';
    await service.createCameraToken(room, { kind: 'door' });
    await service.createCameraToken(room, undefined);
    await service.createCameraToken(room, {});
    expect(kinds).toEqual(['door', 'front', 'front']);
  });

  it('admin_issues_overview_token: ออก token กล้องภาพรวมได้', async () => {
    const { repo } = fakeRepo();
    const kinds: string[] = [];
    repo.saveCameraToken = async (roomId, _hash, kind) => {
      kinds.push(kind);
      return { id: '44444444-4444-4444-8444-444444444444', roomId };
    };
    const result = await new AdminService(repo).createCameraToken(
      '22222222-2222-4222-8222-222222222222',
      { kind: 'overview' },
    );
    expect(kinds).toEqual(['overview']);
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  describe('convertFrontToOverview', () => {
    const room = '22222222-2222-4222-8222-222222222222';
    const FRONT = '55555555-5555-4555-8555-555555555555';
    const NEW_FRONT = '66666666-6666-4666-8666-666666666666';
    function convertRepo(existing: Record<string, string>, failSave = false) {
      const { repo } = fakeRepo();
      const log: string[] = [];
      repo.findCameraId = async (_room, kind) => existing[kind] ?? null;
      repo.setCameraKind = async (id, kind) => void log.push(`kind ${id} ${kind}`);
      repo.saveCameraToken = async (roomId, hash, kind) => {
        log.push(`save ${kind}`);
        if (failSave) throw new Error('db');
        expect(hash).toMatch(/^[a-f0-9]{64}$/);
        return { id: NEW_FRONT, roomId };
      };
      return { repo, log };
    }

    it('เปลี่ยนตัวเดิมเป็น overview ก่อน แล้วออก front ใหม่ คืน token ครั้งเดียว', async () => {
      const { repo, log } = convertRepo({ front: FRONT });
      const result = await new AdminService(repo).convertFrontToOverview(room);
      expect(log).toEqual([`kind ${FRONT} overview`, 'save front']);
      expect(result).toMatchObject({ cameraId: NEW_FRONT, overviewCameraId: FRONT, roomId: room });
      expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('ใส่ front ใหม่พลาด คืนชนิดเดิมของตัวเดิม', async () => {
      const { repo, log } = convertRepo({ front: FRONT }, true);
      await expect(new AdminService(repo).convertFrontToOverview(room)).rejects.toThrow('db');
      expect(log).toEqual([`kind ${FRONT} overview`, 'save front', `kind ${FRONT} front`]);
    });

    it('มี overview แล้ว หรือไม่มี front ได้ 409 และไม่แก้อะไร', async () => {
      const a = convertRepo({ front: FRONT, overview: 'x' });
      await expect(new AdminService(a.repo).convertFrontToOverview(room)).rejects.toMatchObject({
        status: 409,
        code: 'OVERVIEW_EXISTS',
      });
      const b = convertRepo({});
      await expect(new AdminService(b.repo).convertFrontToOverview(room)).rejects.toMatchObject({
        status: 409,
        code: 'NO_FRONT_CAMERA',
      });
      expect(a.log).toEqual([]);
      expect(b.log).toEqual([]);
    });

    it('ห้องไม่มีอยู่ได้ 404', async () => {
      const { repo } = convertRepo({ front: FRONT });
      await expect(
        new AdminService(repo).convertFrontToOverview('99999999-9999-4999-8999-999999999999'),
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  it('ชนิดกล้องที่ไม่รู้จักได้ 400', async () => {
    const { repo } = fakeRepo();
    await expect(
      new AdminService(repo).createCameraToken('22222222-2222-4222-8222-222222222222', {
        kind: 'side',
      }),
    ).rejects.toMatchObject({ status: 400, code: 'BAD_REQUEST' });
  });

  it('ไม่เปลี่ยนบทบาทของเมลใน ADMIN_EMAILS เพราะจะถูกยกกลับเป็นแอดมินทุกคำขอ', async () => {
    const { repo, users } = fakeRepo();
    users[0].email = 'boss@dpu.ac.th';
    const service = new AdminService(repo, {
      adminEmails: ['boss@dpu.ac.th'],
    } as AppConfig);
    await expect(service.changeRole(users[0].id, { role: 'teacher' })).rejects.toMatchObject({
      status: 400,
      code: 'ADMIN_EMAIL_LOCKED',
    });
    expect(users[0].role).toBe('student');
    await expect(service.changeRole(users[0].id, { role: 'admin' })).resolves.toMatchObject({
      role: 'admin',
    });
  });

  it('ไม่สร้าง token ให้ห้องที่ไม่มีอยู่', async () => {
    const { repo } = fakeRepo();
    await expect(
      new AdminService(repo).createCameraToken('99999999-9999-4999-8999-999999999999'),
    ).rejects.toMatchObject({ status: 404, code: 'ROOM_NOT_FOUND' });
  });

  it('คืนรายชื่อห้องและกล้องจาก repo', async () => {
    const { repo, rooms } = fakeRepo();
    await expect(new AdminService(repo).listRooms()).resolves.toEqual(rooms);
    await expect(new AdminService(repo).listCameras()).resolves.toEqual([]);
  });
  it('ประวัติดูกล้อง: ไม่ส่งวันที่ = 7 วันล่าสุดตามเวลาไทย', async () => {
    const { repo } = fakeRepo();
    const spy = vi.spyOn(repo, 'listVideoViews');
    // 17:00Z วันที่ 7 = เช้าวันที่ 8 ของไทย
    vi.useFakeTimers({ now: new Date('2026-11-07T17:00:00Z') });
    try {
      await new AdminService(repo).listVideoViews({});
    } finally {
      vi.useRealTimers();
    }
    expect(spy).toHaveBeenCalledWith('2026-11-02T00:00:00+07:00', '2026-11-09T00:00:00+07:00');
  });

  it('ประวัติดูกล้อง: ช่วงเกิน 31 วันหรือวันที่ผิดได้ 400', async () => {
    const { repo } = fakeRepo();
    const service = new AdminService(repo);
    await expect(
      service.listVideoViews({ from: '2026-10-01', to: '2026-11-01' }),
    ).rejects.toMatchObject({ status: 400, code: 'RANGE_TOO_LONG' });
    await expect(
      service.listVideoViews({ from: '2026-11-05', to: '2026-11-01' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(service.listVideoViews({ from: 'x' })).rejects.toMatchObject({ status: 400 });
    await expect(service.listVideoViews({ from: '2026-10-02', to: '2026-11-01' })).resolves.toEqual(
      [],
    );
  });
});
