/// <reference types="node" />
import type { Page, Route, WebSocketRoute } from '@playwright/test';

export const NOW = '2026-12-24T08:35:00+07:00';
const at = (date: string, time: string) => `${date}T${time}:00+07:00`;
const session = (id: string, courseId: string, date: string, from: string, to: string, more = {}) =>
  ({ id, courseId, kind: 'class', title: null, onDate: date, startsAt: at(date, from), endsAt: at(date, to), roomName: '593', ...more });

export const courses = [
  { id: 'c1', code: 'CE360', name: 'วิศวกรรมซอฟต์แวร์', section: '001' },
  { id: 'c2', code: 'CE401', name: 'โครงงานวิศวกรรม', section: null },
];
export const sessions = [
  session('s1', 'c1', '2026-12-24', '09:00', '12:00'),
  session('s2', 'c2', '2026-12-24', '18:00', '21:00', { kind: 'exam', title: 'กลางภาค' }),
  session('s3', 'c1', '2026-12-26', '09:00', '12:00'),
];
const row = { courseCode: 'GE101', courseName: 'ภาษาอังกฤษ', section: '002', teacherName: 'อ. ทดสอบ', weekday: 5, startTime: '13:00', endTime: '15:00', roomName: '201' };
export const timetable = {
  identity: { studentId: '60000001', fullName: 'นักศึกษา ตัวอย่าง' }, ownershipProof: 'proof', rows: [row],
  savedAt: '2026-12-01T00:00:00Z', expiresAt: '2027-05-01T00:00:00Z',
};
const counts = { present: 8, late: 2, absent: 1, leave: 1, pending: 0, total: 12 };
export const history = (['present', 'late', 'absent'] as const).map((status, index) => ({
  sessionId: `h${index}`, onDate: `2026-12-1${index}`, startsAt: at(`2026-12-1${index}`, '09:00'), endsAt: at(`2026-12-1${index}`, '12:00'),
  kind: 'class', title: null, roomName: '593', status, firstSeenAt: null, outOfRoomSeconds: 0, imageUrl: null,
}));
const leaveSession = ({ id, courseId, ...rest }: (typeof sessions)[number]) => {
  const course = courses.find(item => item.id === courseId)!;
  return { id, courseId, ...rest, courseCode: course.code, courseName: course.name, section: course.section, cancelled: false };
};
export const leaveRequest = (id: string, status: string, of = sessions[2]) => ({
  id, sessionId: of.id, session: leaveSession(of), student: { id: 'u1', studentId: '60000001', fullName: 'นักศึกษา ตัวอย่าง' }, reason: 'มีไข้สูง', status,
  reviewNote: null, ocrText: '', ocrStatus: 'completed', createdAt: '2026-12-23T18:30:00Z', attachments: [],
});

type Reply = unknown | ((route: Route) => unknown);
export const fail = (status: number, code: string, message: string) => (route: Route) =>
  route.fulfill({ status, json: { error: { code, message } }, headers: CORS });
export const offline = (route: Route) => route.abort();
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

// ค่าที่ตอบเปลี่ยนได้ระหว่างเทสต์ ฟังก์ชันคือจัดการคำขอเอง
export function replies(changes: Record<string, Reply> = {}): Record<string, Reply> {
  return {
    'GET /me': { id: 'u1', email: 'student@example.test', fullName: 'นักศึกษา ตัวอย่าง', role: 'student', studentId: '60000001', pdpaConsentAt: '2026-01-01', identityVerifiedAt: '2026-01-01' },
    'GET /me/face': { done: ['front', 'left', 'right', 'up', 'down'], complete: true, verified: true },
    'GET /me/studies': { from: '2026-12-20', to: '2026-12-30', courses, sessions },
    'GET /me/timetable': timetable,
    'GET /me/reports/attendance': { summary: { counts, attendanceRate: 91.7 }, courses: courses.map(course => ({ course, counts, attendanceRate: 91.7 })) },
    'GET /me/reports/attendance/c1': { student: { counts, attendanceRate: 91.7, outOfRoomSeconds: 0, sessions: history } },
    'GET /me/reports/attendance/c2': { student: { counts, attendanceRate: 91.7, outOfRoomSeconds: 0, sessions: [] } },
    'GET /leave-requests/sessions': sessions.map(leaveSession),
    'GET /leave-requests/mine': [],
    'GET /me/notices/unread': { unread: false },
    'GET /me/notices/settings': { off: [] },
    ...changes,
  };
}

export interface Start { api?: Record<string, Reply>; signedIn?: boolean; tokenExpired?: boolean; lang?: string }

export async function start(page: Page, { api = replies(), signedIn = true, tokenExpired = false, lang = 'th' }: Start = {}) {
  await page.clock.install({ time: new Date(NOW) });
  await page.route(/127\.0\.0\.1:3213/, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ headers: CORS });
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/auth/')) {
      const reply = api.auth;
      return typeof reply === 'function' ? reply(route) : route.fulfill({ json: {}, headers: CORS });
    }
    const key = `${request.method()} ${path.replace(/^\/api/, '')}`;
    if (!(key in api)) throw new Error(`เทสต์ไม่ได้เตรียมคำตอบของ ${key}`);
    const reply = api[key];
    return typeof reply === 'function' ? reply(route) : route.fulfill({ json: { data: reply }, headers: CORS });
  });
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, socket => {
    lines.set(page, socket);
    socket.onMessage(message => {
      const [join, ref, topic] = JSON.parse(String(message)) as string[];
      socket.send(JSON.stringify([join, ref, topic, 'phx_reply', { status: 'ok', response: {} }]));
    });
  });
  // ในแอปจริงใช้นิ้วปัด ไม่มีการลากคลุมข้อความแบบเมาส์ ปล่อยไว้การลากครั้งต่อไปจะกลายเป็นลากข้อความ
  await page.addInitScript(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('*:not(input, textarea) { user-select: none !important; }');
    document.adoptedStyleSheets.push(sheet);
  });
  await page.addInitScript(([signedIn, expiresAt, lang]) => {
    if (sessionStorage.getItem('prepared')) return;
    sessionStorage.setItem('prepared', '1');
    localStorage.setItem('classping-preferences', JSON.stringify({ lang, scheme: 'light' }));
    if (signedIn) localStorage.setItem('sb-127-auth-token', JSON.stringify({
      access_token: 'a.b.c', refresh_token: 'refresh', expires_at: expiresAt, expires_in: 3600, token_type: 'bearer',
      user: { id: 'u1', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' },
    }));
  }, [signedIn, Date.parse(NOW) / 1000 + (tokenExpired ? -60 : 864_000), lang] as const);
  await page.goto('/');
  return api;
}

// เซิร์ฟเวอร์บอกว่ามีเรื่องใหม่ผ่านช่องส่งสด
const lines = new WeakMap<Page, WebSocketRoute>();
export const signal = (page: Page) => lines.get(page)!.send(JSON.stringify([null, null, 'realtime:notices-u1', 'broadcast', { type: 'broadcast', event: 'new', payload: {} }]));

// ให้เวลาผ่านไปทีละช่วง สายสดต้องได้ตอบเซิร์ฟเวอร์ทุก 25 วินาที ข้ามทีเดียวจะนึกว่าสายหลุด
export async function pass(page: Page, ms: number) {
  for (let left = ms; left > 0; left -= 20_000) {
    await page.clock.runFor(Math.min(left, 20_000));
    await page.waitForTimeout(30);
  }
}

export const json = (route: Route, data: unknown) => route.fulfill({ json: { data }, headers: CORS });
export const raw = (route: Route, body: unknown) => route.fulfill({ json: body, headers: CORS });

export const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).last();
export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true }).first();
export const text = (page: Page, value: string | RegExp) => page.getByText(value).filter({ visible: true }).first();

// เบราว์เซอร์ไม่มีตัวจัดการไฟล์ของเครื่อง ทำให้คลาส File ของ expo สร้างได้พอให้แนบไฟล์
const fileClass = () => { Object.defineProperty(Object.prototype, 'validatePath', { value() {}, configurable: true, writable: true }); };
export const allowFiles = (page: Page) => page.evaluate(fileClass);
export async function attach(page: Page) {
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'ไฟล์').click();
  await (await chooser).setFiles({ name: 'ใบรับรองแพทย์.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
}

// กล้องปลอมเป็นภาพวาด ไม่เปิดกล้องจริงของเครื่องที่รันเทสต์
export async function fakeCamera(page: Page, state: 'granted' | 'prompt' | 'denied' = 'granted') {
  // สแกนเริ่มเองทันทีที่กล้องพร้อม ต้องแนบรูปได้ก่อนเปิดหน้า
  await page.addInitScript(fileClass);
  await page.addInitScript(paintedCamera, state);
}
function paintedCamera(state: string) {
  const camera = { state, broken: false };
  Object.assign(window, { camera });
  const canvas = Object.assign(document.createElement('canvas'), { width: 1600, height: 900 });
  const paint = () => canvas.getContext('2d')!.fillRect(0, 0, 1600, 900);
  Object.defineProperty(navigator, 'mediaDevices', { value: {
    getUserMedia: async () => {
      if (camera.state === 'denied') throw new Error('Permission denied');
      camera.state = 'granted';
      const stream = canvas.captureStream();
      // วิดีโอจะมีภาพเมื่อมีการวาดหลังเริ่มจับ
      for (let turn = 0; turn < 40; turn += 1) setTimeout(paint, turn * 50);
      return stream;
    },
    enumerateDevices: async () => [{ kind: 'videoinput', label: 'front', deviceId: 'front' }],
    getSupportedConstraints: () => ({ facingMode: true, width: true, height: true }),
  } });
  navigator.permissions.query = async () => ({ state: camera.state }) as PermissionStatus;
  // กล้องที่ถ่ายไม่ติด ภาพเป็นค่าว่าง
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...input: unknown[]) {
    if (camera.broken && input[0] instanceof HTMLVideoElement) throw new Error('กล้องยังไม่พร้อม');
    return (draw as (...input: unknown[]) => void).apply(this, input);
  } as typeof draw;
}
export const setCamera = (page: Page, change: { state?: string; broken?: boolean }) =>
  page.evaluate((change) => { Object.assign((window as unknown as { camera: object }).camera, change); }, change);

// ภาพหน้าจอบัตร ชื่อไฟล์แบบที่ Android ตั้งให้
export const CARD_FILE = 'Screenshot_20261224-083000.png';
export async function pickCard(page: Page, file: { name?: string; buffer?: Buffer } = {}) {
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'เลือกภาพบัตรนักศึกษา').click();
  const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await (await chooser).setFiles({ name: CARD_FILE, mimeType: 'image/png', buffer: picture, ...file });
}
