import { beforeEach, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ os: 'android', expoGo: false, projectId: 'p1' as string | undefined, saved: new Map<string, string>(), order: [] as string[] }));
const push = vi.hoisted(() => ({
  AndroidImportance: { HIGH: 6 },
  setNotificationChannelAsync: vi.fn(), getPermissionsAsync: vi.fn(), requestPermissionsAsync: vi.fn(), getExpoPushTokenAsync: vi.fn(), unregisterForNotificationsAsync: vi.fn(),
  dismissAllNotificationsAsync: vi.fn(), clearLastNotificationResponse: vi.fn(), getLastNotificationResponse: vi.fn(), addNotificationResponseReceivedListener: vi.fn(), addNotificationReceivedListener: vi.fn(),
}));
const server = vi.hoisted(() => vi.fn<(path: string, init: RequestInit, timeoutMs?: number) => Promise<unknown>>());
vi.mock('react-native', () => ({ Platform: { get OS() { return phone.os; } } }));
vi.mock('expo', () => ({ isRunningInExpoGo: () => phone.expoGo }));
vi.mock('expo-constants', () => ({ default: { get expoConfig() { return { extra: { eas: { projectId: phone.projectId } } }; } } }));
vi.mock('expo-notifications', () => push);
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (key: string) => phone.saved.get(key) ?? null, setItem: async (key: string, value: string) => { phone.saved.set(key, value); }, removeItem: async (key: string) => { phone.saved.delete(key); },
} }));
vi.mock('./api', () => ({ apiQuiet: server }));

const TOKEN = 'ExponentPushToken[abcdefghijklmnop]';
let app: typeof import('./push');
const devices = () => server.mock.calls.map(([, init]) => [init.method, JSON.parse(init.body as string)]);

beforeEach(async () => {
  Object.assign(phone, { os: 'android', expoGo: false, projectId: 'p1', order: [] });
  phone.saved.clear();
  server.mockReset().mockImplementation(async (_path, init) => { phone.order.push(init.method!); });
  for (const call of Object.values(push)) if (vi.isMockFunction(call)) call.mockReset();
  push.getPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  push.setNotificationChannelAsync.mockImplementation(async () => { phone.order.push('ช่อง'); });
  push.requestPermissionsAsync.mockImplementation(async () => { phone.order.push('ถาม'); return { granted: true, canAskAgain: true }; });
  push.getExpoPushTokenAsync.mockImplementation(async () => { phone.order.push('รหัส'); return { data: TOKEN }; });
  push.unregisterForNotificationsAsync.mockImplementation(async () => { phone.order.push('เลิกรับ'); });
  push.getLastNotificationResponse.mockReturnValue(null);
  for (const add of [push.addNotificationResponseReceivedListener, push.addNotificationReceivedListener]) add.mockReturnValue({ remove: vi.fn() });
  vi.resetModules();
  app = await import('./push');
});

it.each([
  ['Expo Go', { expoGo: true }], ['iPhone', { os: 'ios' }], ['เว็บ', { os: 'web' }], ['แอปที่ยังไม่ผูกกับ Expo', { projectId: undefined }],
])('%s ไม่แตะส่วนแจ้งเตือนของเครื่องเลย', async (_name, where) => {
  Object.assign(phone, where);
  expect(await app.pushState()).toBe('none');
  expect(await app.askPush()).toBe('none');
  await app.registerDevice('th');
  await app.dropDevice();
  app.watchPush({ onTap: vi.fn(), onArrive: vi.fn() })();
  expect([phone.order, server.mock.calls]).toEqual([[], []]);
  for (const call of Object.values(push)) if (vi.isMockFunction(call)) expect(call).not.toHaveBeenCalled();
});

it.each([
  [{ granted: true, canAskAgain: true }, 'on'], [{ granted: false, canAskAgain: true }, 'ask'], [{ granted: false, canAskAgain: false }, 'blocked'],
])('สิทธิ์ของเครื่อง %j คือ %s', async (permission, state) => {
  push.getPermissionsAsync.mockResolvedValue(permission);
  expect(await app.pushState()).toBe(state);
});

it('สร้างช่องแจ้งเตือนก่อนถามสิทธิ์ Android รุ่นใหม่ถึงจะยอมถาม', async () => {
  expect(await app.askPush()).toBe('on');
  expect(phone.order).toEqual(['ช่อง', 'ถาม']);
  expect(push.setNotificationChannelAsync).toHaveBeenCalledWith('default', expect.objectContaining({ importance: 6 }));
  push.requestPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
  expect(await app.askPush()).toBe('blocked');
});

it('บางเครื่องสร้างช่องไม่สำเร็จ ปุ่มต้องไม่เงียบ ยังถามสิทธิ์และลงทะเบียนต่อ', async () => {
  push.setNotificationChannelAsync.mockRejectedValue(new Error('native'));
  expect(await app.askPush()).toBe('on');
  await app.registerDevice('th');
  expect(devices()).toEqual([['PUT', { token: TOKEN, language: 'th' }]]);
});

it('ลงทะเบียนเครื่องครั้งเดียว เปลี่ยนภาษาแล้วบอกใหม่', async () => {
  await app.registerDevice('th');
  await app.registerDevice('th');
  expect(phone.order).toEqual(['ช่อง', 'รหัส', 'PUT']);
  expect(push.getExpoPushTokenAsync).toHaveBeenCalledWith({ projectId: 'p1' });
  await app.registerDevice('en');
  expect(devices()).toEqual([['PUT', { token: TOKEN, language: 'th' }], ['PUT', { token: TOKEN, language: 'en' }]]);
});

it('ลงทะเบียนไม่สำเร็จ ครั้งหน้าลองใหม่', async () => {
  server.mockRejectedValueOnce(new Error('offline'));
  await expect(app.registerDevice('th')).rejects.toThrow('offline');
  await app.registerDevice('th');
  expect(devices()).toHaveLength(2);
});

it('กดออกจากระบบ บอกเซิร์ฟเวอร์ก่อน แล้วเครื่องเลิกรับและเก็บข้อความเก่าออกจากจอ', async () => {
  await app.registerDevice('th');
  phone.order = [];
  await app.leaveDevice();
  await app.dropDevice();
  expect(devices().at(-1)).toEqual(['DELETE', { token: TOKEN }]);
  expect(server.mock.calls.at(-1)![2]).toBeLessThanOrEqual(3000);
  expect(phone.order).toEqual(['DELETE', 'เลิกรับ']);
  expect(push.dismissAllNotificationsAsync).toHaveBeenCalled();
  expect(push.clearLastNotificationResponse).toHaveBeenCalled();
  expect(phone.saved.size).toBe(0);
});

it('ออกตอนไม่มีเน็ตได้ เปิดแอปครั้งหน้าเลิกรับให้ ไม่ค้างเป็นของคนเดิม', async () => {
  await app.registerDevice('th');
  server.mockRejectedValue(new Error('offline'));
  push.unregisterForNotificationsAsync.mockRejectedValueOnce(new Error('offline'));
  await app.leaveDevice();
  await app.dropDevice();
  expect(phone.saved.size).toBe(1);
  await app.dropDevice();
  expect(phone.saved.size).toBe(0);
});

it('ไม่เคยลงทะเบียน ออกจากระบบแล้วไม่ต้องทำอะไร', async () => {
  await app.leaveDevice();
  await app.dropDevice();
  expect([phone.order, push.unregisterForNotificationsAsync.mock.calls]).toEqual([[], []]);
});

it('ออกจากระบบระหว่างรอรหัสเครื่อง ไม่ลงทะเบียนให้คนที่ออกไปแล้ว', async () => {
  let give = (_value: { data: string }) => {};
  push.getExpoPushTokenAsync.mockReturnValue(new Promise(done => { give = done; }));
  const registering = app.registerDevice('th');
  await vi.waitFor(() => expect(push.getExpoPushTokenAsync).toHaveBeenCalled());
  await app.leaveDevice();
  give({ data: TOKEN });
  await registering;
  expect(server).not.toHaveBeenCalled();
});

it('คนใหม่เข้าระบบทันที รอเครื่องเลิกรับของคนเก่าเสร็จก่อนค่อยลงทะเบียน', async () => {
  await app.registerDevice('th');
  phone.order = [];
  let finish = () => {};
  push.unregisterForNotificationsAsync.mockReturnValue(new Promise<void>(done => { finish = () => { phone.order.push('เลิกรับ'); done(); }; }));
  const dropping = app.dropDevice();
  const registering = app.registerDevice('zh');
  await vi.waitFor(() => expect(push.unregisterForNotificationsAsync).toHaveBeenCalled());
  finish();
  await Promise.all([dropping, registering]);
  expect(phone.order).toEqual(['เลิกรับ', 'ช่อง', 'รหัส', 'PUT']);
  expect(phone.saved.size).toBe(1);
});

const tapped = (identifier: string, data: unknown) => ({ notification: { request: { identifier, content: { data } } } });

it('กดข้อความตอนแอปปิดอยู่หรือพับอยู่ พาไปครั้งเดียว ข้อความที่ไม่รู้จักเปิดแอปเฉยๆ', async () => {
  const onTap = vi.fn();
  const onArrive = vi.fn();
  push.getLastNotificationResponse.mockReturnValue(tapped('1', { kind: 'exam', courseId: 'c1' }));
  app.watchPush({ onTap, onArrive });
  await vi.waitFor(() => expect(onTap).toHaveBeenCalledTimes(1));
  expect(push.clearLastNotificationResponse).toHaveBeenCalled();
  const tap = push.addNotificationResponseReceivedListener.mock.calls[0][0] as (response: unknown) => void;
  tap(tapped('1', { kind: 'exam', courseId: 'c1' }));
  expect(onTap).toHaveBeenCalledTimes(1);
  tap(tapped('2', { kind: 'leave' }));
  tap(tapped('3', { kind: 'อื่น' }));
  expect(onTap.mock.calls).toEqual([[{ kind: 'exam', courseId: 'c1' }], [{ kind: 'leave', courseId: null }]]);
  (push.addNotificationReceivedListener.mock.calls[0][0] as () => void)();
  expect(onArrive).toHaveBeenCalledTimes(1);
});

it('ปิดหน้าไปก่อนเครื่องพร้อม ไม่ฟังค้างไว้ ปิดทีหลังก็เลิกฟัง', async () => {
  const onTap = vi.fn();
  app.watchPush({ onTap, onArrive: vi.fn() })();
  await new Promise(done => setTimeout(done, 20));
  expect(push.addNotificationResponseReceivedListener).not.toHaveBeenCalled();
  const removed = vi.fn();
  for (const add of [push.addNotificationResponseReceivedListener, push.addNotificationReceivedListener]) add.mockReturnValue({ remove: removed });
  const stop = app.watchPush({ onTap, onArrive: vi.fn() });
  await vi.waitFor(() => expect(push.addNotificationReceivedListener).toHaveBeenCalled());
  stop();
  expect(removed).toHaveBeenCalledTimes(2);
});
