import { createElement, type ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { mount, parts, run, startClock, wait } from '../testing/phone';

// บัตรนักศึกษาและใบรับรองแพทย์ที่แอปคัดลอกไว้ในเครื่อง ใช้เสร็จแล้วต้องไม่เหลือ
const phoneFiles = vi.hoisted(() => ({ kept: new Set<string>(), size: 1000, unreadable: false, turn: 0 }));
const picked = vi.hoisted(() => ({ next: null as string | null, document: null as { uri: string; name: string } | null }));
const api = vi.hoisted(() => ({ get: {} as Record<string, unknown>, submit: vi.fn(), preview: vi.fn(), read: vi.fn(), scan: vi.fn() }));
const asked = vi.hoisted(() => ({ choices: [] as { text: string; onPress?: () => void }[] }));

vi.mock('../lib/push', () => ({ leaveDevice: async () => {} }));
vi.mock('react-native', async () => {
  const { part, reactNative } = await import('../testing/phone');
  return {
    ...await reactNative(), View: part('View'), ScrollView: part('ScrollView'), ActivityIndicator: part('ActivityIndicator'), RefreshControl: part('RefreshControl'),
    Alert: { alert: (_title: string, _message: string, choices: typeof asked.choices) => { asked.choices = choices; } },
  };
});
const stub = vi.hoisted(() => (...names: string[]) => async () => {
  const { part } = await import('../testing/phone');
  return Object.fromEntries(names.map(name => [name, part(name)]));
});
vi.mock('react-native-safe-area-context', stub('SafeAreaView'));
vi.mock('../ui/primitives', stub('Pressable', 'Text', 'TextInput', 'ScrollView'));
vi.mock('../ui/AppIcon', stub('AppIcon'));
vi.mock('../ui/Band', stub('Band'));
vi.mock('../ui/Fold', stub('Fold'));
vi.mock('../ui/StackedPage', stub('StackedPage'));
vi.mock('../ui/SelectField', stub('SelectField'));
vi.mock('../ui/EnrollmentStep', async () => {
  const { createElement, Fragment } = await import('react');
  return { EnrollmentStep: ({ footer, children }: { footer: ReactNode; children: ReactNode }) => createElement(Fragment, null, footer, children) };
});
vi.mock('../ui/motion', async () => ({ ...await stub('Arrived', 'Reveal', 'Scene')(), useChange: () => ({ from: 1, above: true }), useWaited: () => false }));
vi.mock('../ui/Skeleton', async () => ({ ...await stub('Skeleton', 'TextBone')(), rowFade: () => ({}), times: () => null, titleWidth: () => 0, detailWidth: () => 0 }));
vi.mock('../ui/screen', () => ({ useInsets: () => ({ top: 0 }) }));
vi.mock('../ui/theme', () => ({ themed: () => () => ({}), useTheme: () => ({ colors: {}, workspace: {} }), themes: { light: { workspace: {} } } }));
vi.mock('react-native-svg', async () => ({ ...await stub('Circle', 'Path')(), default: (await import('../testing/phone')).part('Svg') }));
vi.mock('expo-status-bar', stub('StatusBar'));
vi.mock('expo-camera', async () => {
  const { useImperativeHandle } = await import('react');
  const Camera = (await import('../testing/phone')).part('CameraView');
  const takePictureAsync = async () => { const uri = `ใบหน้า-${++phoneFiles.turn}`; phoneFiles.kept.add(uri); return { uri }; };
  return {
    CameraView: (props: Parameters<typeof Camera>[0]) => { useImperativeHandle(props.ref as never, () => ({ takePictureAsync, getAvailablePictureSizesAsync: async () => [] }), []); return Camera(props); },
    useCameraPermissions: () => [{ granted: true }, async () => {}, async () => {}],
  };
});
vi.mock('./LeaveDocumentFields', stub('LeaveDocumentFields'));
vi.mock('./LeaveRequests', stub('LeaveRequests', 'LeaveRequestsSkeleton'));
vi.mock('./ConsentScreen', stub('ConsentScreen'));
vi.mock('./StudentNavigator', stub('HomeOutline', 'StudentNavigator'));
vi.mock('./EnrollScreen', stub('EnrollScreen'));
vi.mock('./WebOnlyScreen', stub('WebOnlyScreen'));
vi.mock('../lib/preferences', () => ({ useT: () => (text: string) => text }));
vi.mock('../lib/session', () => ({ endSession: async () => {} }));
vi.mock('../lib/api', () => {
  const answer = async (path: string) => path === '/me/timetable/preview' ? api.read() : api.get[path];
  return { ApiError: class ApiError extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message); } }, apiGet: answer, apiFetch: answer };
});
vi.mock('../lib/pick-document', () => ({ pickDocument: async () => { if (picked.document) phoneFiles.kept.add(picked.document.uri); return picked.document; } }));
vi.mock('expo-file-system', () => ({
  File: class {
    size = phoneFiles.size;
    constructor(readonly uri: string) {}
    get exists() { return phoneFiles.kept.has(this.uri); }
    delete() { phoneFiles.kept.delete(this.uri); }
  },
  Paths: { cache: { uri: 'file:///cache/' } },
}));
vi.mock('expo-image-picker', () => {
  const choose = async () => {
    if (!picked.next) return { canceled: true, assets: null };
    phoneFiles.kept.add(picked.next);
    return { canceled: false, assets: [{ uri: picked.next, fileName: 'รูป.heic' }] };
  };
  return { requestCameraPermissionsAsync: async () => ({ granted: true }), launchCameraAsync: choose, launchImageLibraryAsync: choose };
});
vi.mock('../lib/face', () => {
  const convert = async () => {
    if (phoneFiles.unreadable) throw new Error('เปิดไม่ได้');
    const uri = `แปลง-${++phoneFiles.turn}`;
    phoneFiles.kept.add(uri);
    return uri;
  };
  return { discardCached: (uri: string | null) => { if (uri) phoneFiles.kept.delete(uri); }, prepareCard: convert, prepareDocument: convert, takenOn: () => null, uploadPose: api.scan, verifyIdentity: api.scan };
});
vi.mock('../lib/leave', async original => ({ ...await original<object>(), submitLeave: api.submit, previewLeave: api.preview }));

const { MeScreen } = await import('./MeScreen');
const { LeaveScreen } = await import('./LeaveScreen');
const { TimetableUpload } = await import('./TimetableUpload');
const { EnrollScreen } = await vi.importActual<typeof import('./EnrollScreen')>('./EnrollScreen');
const { ApiError } = await import('../lib/api');

type Props = Record<string, unknown>;
const on = (name: string) => parts<Props>(name)[0];
const call = async (props: Props, action: string, ...input: unknown[]) => { run(() => { (props[action] as (...all: unknown[]) => void)(...input); }); await wait(20); };
const kept = () => [...phoneFiles.kept];
// ปุ่มที่มีข้อความนี้อยู่ข้างใน
const words = (node: unknown): string => Array.isArray(node) ? node.map(words).join('') : typeof node === 'string' ? node : node && typeof node === 'object' ? words((node as { props?: Props }).props?.children) : '';
const press = async (label: string) => call(parts<Props>('Pressable').find(one => words(one.children).includes(label))!, 'onPress');

beforeEach(() => {
  startClock();
  phoneFiles.kept.clear();
  Object.assign(phoneFiles, { size: 1000, unreadable: false, turn: 0 });
  Object.assign(picked, { next: null, document: null });
  api.submit.mockReset().mockResolvedValue({ id: 'l1' });
  api.preview.mockReset().mockResolvedValue({ text: '', reason: '', documentDetails: { facility: '', documentDate: '', leaveStartDate: '', leaveEndDate: '' }, missingFields: [] });
  api.read.mockReset().mockResolvedValue({ identity: null, ownershipProof: null, rows: [], results: [], warnings: [] });
  api.scan.mockReset();
});

async function openEnrolment() {
  api.get = { '/me': { id: 'u1', studentId: '60000001', role: 'student', pdpaConsentAt: '2026-01-01' }, '/me/face': { done: [], complete: false, verified: false } };
  const app = await mount(() => null, {}, () => createElement(MeScreen, {}));
  await wait(20);
  picked.next = 'บัตรจากคลัง';
  return app;
}

it('ภาพบัตรนักศึกษาเหลือไว้แค่ใบที่กำลังใช้ บัตรไม่ผ่านแล้วลบ ออกจากระบบหรือปิดหน้าแล้วลบ', async () => {
  const app = await openEnrolment();
  await press('เลือกภาพบัตรนักศึกษา');
  expect(on('EnrollScreen').card).toEqual({ uri: 'แปลง-1', takenOn: null });
  expect(kept()).toEqual(['แปลง-1']);
  await call(on('EnrollScreen'), 'onCardRejected', 'บัตรไม่ใช่ของวันนี้');
  expect(kept()).toEqual([]);
  await press('เลือกภาพบัตรนักศึกษา');
  expect(kept()).toEqual(['แปลง-2']);
  await call(on('EnrollScreen'), 'onSignOut');
  expect(kept()).toEqual([]);
  phoneFiles.kept.add('แปลง-2');
  await app.unmount();
  expect(kept()).toEqual([]);
});

it('เปิดภาพบัตรไม่ได้ สำเนาที่คัดลอกมาจากคลังไม่ค้างในเครื่อง', async () => {
  await openEnrolment();
  phoneFiles.unreadable = true;
  await press('เลือกภาพบัตรนักศึกษา');
  expect(kept()).toEqual([]);
});

it('รูปใบหน้าลบทุกใบหลังส่ง ไม่ว่าผ่านหรือไม่ ภาพบัตรลบเมื่อยืนยันแล้ว', async () => {
  const seen: string[][] = [], onComplete = vi.fn();
  const answers = [() => { throw new ApiError(422, 'FACE_NOT_FOUND', 'ไม่พบใบหน้า'); }, () => ({ done: ['front'], complete: false }), () => ({ done: ['front', 'left', 'right', 'up', 'down'], complete: true })];
  api.scan.mockImplementation(async () => { seen.push(kept()); return answers.shift()!(); });
  phoneFiles.kept.add('บัตร');
  await mount(() => null, {}, () => createElement(EnrollScreen, { done: [], card: { uri: 'บัตร', takenOn: null }, onCardRejected: () => {}, onComplete, onSignOut: () => {} }));
  await call(on('CameraView'), 'onCameraReady');
  await wait(20_000);
  expect(onComplete).toHaveBeenCalledTimes(1);
  // ตอนส่งมีรูปใบเดียวเสมอ ใบก่อนไม่ค้าง
  expect(seen).toEqual([['บัตร', 'ใบหน้า-1'], ['บัตร', 'ใบหน้า-2'], ['ใบหน้า-3']]);
  expect(kept()).toEqual([]);
});

it('ตารางเรียนที่อัปโหลด อ่านเสร็จหรืออ่านไม่ได้ก็ไม่ค้างในเครื่อง', async () => {
  api.get = { '/me/timetable': null };
  await mount(() => null, {}, () => createElement(TimetableUpload, { onImported: () => {}, working: { current: false } }));
  await wait(20);
  const choose = async (label: string) => { await press('อัปโหลด'); run(() => asked.choices.find(({ text }) => text === label)!.onPress!()); await wait(20); };
  Object.assign(picked, { next: 'รูปตาราง', document: { uri: 'ตาราง', name: 'ตาราง.pdf' } });
  api.read.mockImplementationOnce(async () => { expect(kept()).toEqual(['รูปตาราง', 'แปลง-1']); throw new ApiError(422, 'UNREADABLE', 'อ่านไม่ได้'); });
  await choose('คลังรูปภาพ');
  expect(kept()).toEqual([]);
  phoneFiles.unreadable = true;
  await choose('คลังรูปภาพ');
  expect(kept()).toEqual([]);
  phoneFiles.size = 10 * 1024 * 1024 + 1;
  await choose('เลือกไฟล์');
  expect(kept()).toEqual([]);
  expect(api.read).toHaveBeenCalledTimes(1);
  phoneFiles.size = 10 * 1024 * 1024;
  await choose('เลือกไฟล์');
  expect(api.read).toHaveBeenCalledTimes(2);
  expect(kept()).toEqual([]);
});

const session = { id: 's1', courseId: 'c1', courseCode: 'CE360', courseName: 'วิชา', section: '001', kind: 'class', title: null, roomName: '593', onDate: '2026-12-26', startsAt: '2026-12-26T02:00:00Z', endsAt: '2026-12-26T05:00:00Z' };
async function openLeave() {
  api.get = { '/leave-requests/sessions': [session], '/leave-requests/mine': [] };
  let writing = true;
  const onClose = vi.fn();
  const app = await mount(() => null, {}, () => createElement(LeaveScreen, { active: true, focusTick: 0, writing, onWrite: () => {}, onBack: () => {}, onClose }));
  await wait(20);
  return { onClose, unmount: app.unmount, leave: async () => { writing = false; await app.update({}); await wait(20); } };
}
const attach = async (uri: string, name = 'ใบรับรองแพทย์.pdf') => { picked.document = { uri, name }; await press('ไฟล์'); };

it('หลักฐานการลาที่แนบอยู่ยังใช้ได้ เปลี่ยนไฟล์แล้วลบไฟล์เก่า ออกจากฟอร์มแล้วไม่เหลือ', async () => {
  const form = await openLeave();
  await attach('ใบแรก');
  expect(kept()).toEqual(['ใบแรก']);
  picked.next = 'รูปจากคลัง';
  await press('คลังภาพ');
  expect(kept()).toEqual(['แปลง-1']);
  await form.leave();
  expect(kept()).toEqual([]);
});

it('ไฟล์ที่ใช้ไม่ได้ไม่ค้างในเครื่อง และไฟล์ที่แนบไว้ก่อนยังอยู่', async () => {
  await openLeave();
  await attach('ใบแรก');
  await attach('เอกสาร', 'ใบลา.docx');
  expect(kept()).toEqual(['ใบแรก']);
  phoneFiles.size = 25 * 1024 * 1024 + 1;
  await attach('ใบใหญ่');
  expect(kept()).toEqual(['ใบแรก']);
  phoneFiles.unreadable = true;
  picked.next = 'รูปเสีย';
  await press('ถ่ายรูป');
  expect(kept()).toEqual(['ใบแรก']);
});

it('ส่งใบลาไม่ผ่านไฟล์ยังอยู่ให้ส่งใหม่ ส่งแล้วลบ', async () => {
  const form = await openLeave();
  await attach('ใบแรก');
  await call(on('SelectField'), 'onChange', 'c1');
  await call(parts<Props>('SelectField').find(one => one.label === 'วันและคาบเรียน')!, 'onChange', 's1');
  await call(on('TextInput'), 'onChangeText', 'ไม่สบาย');
  api.submit.mockRejectedValueOnce(new Error('ระบบไม่พร้อม'));
  await press('ส่งคำขอลา');
  expect(api.submit).toHaveBeenCalledTimes(1);
  expect(kept()).toEqual(['ใบแรก']);
  await press('ส่งคำขอลา');
  expect(api.submit.mock.calls[1].slice(0, 3)).toEqual([['s1'], 'ไม่สบาย', { uri: 'ใบแรก', fileName: 'ใบรับรองแพทย์.pdf' }]);
  expect(form.onClose).toHaveBeenCalledTimes(1);
  expect(kept()).toEqual([]);
});

it('ออกจากระบบทั้งที่ฟอร์มเปิดอยู่ หลักฐานไม่ค้างในเครื่อง', async () => {
  const form = await openLeave();
  await attach('ใบแรก');
  await form.unmount();
  expect(kept()).toEqual([]);
});
