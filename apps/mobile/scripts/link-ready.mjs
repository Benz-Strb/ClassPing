import { Resolver, promises as dns } from 'node:dns';

const POLL_MS = 1000;
const LIMIT_MS = 90_000;
// ไม่มีเซิร์ฟเวอร์ไหนตอบเลยติดกันเท่านี้ แปลว่าเน็ตนี้ไม่ให้ถาม DNS เอง
const SILENT_ROUNDS = 3;

// ถามเซิร์ฟเวอร์ DNS ของ Cloudflare เจ้าของลิงก์โดยตรง ถ้าถาม DNS ของ Wi-Fi แล้วยังไม่เจอ
// มันจะจำไว้ว่าไม่มีลิงก์นี้ มือถือที่ใช้ Wi-Fi เดียวกันจะเปิดไม่ติดไปอีกพักหนึ่ง
export async function ownerLookups(domain) {
  try {
    const names = await dns.resolveNs(domain);
    const ips = (await Promise.all(names.map((name) => dns.resolve4(name)))).flat();
    return ips.map((ip) => {
      const resolver = new Resolver({ timeout: 1500, tries: 1 });
      resolver.setServers([ip]);
      return (host) => new Promise((resolve) => {
        resolver.resolve4(host, (error) => {
          if (!error) return resolve('found');
          resolve(error.code === 'ENOTFOUND' || error.code === 'ENODATA' ? 'missing' : 'silent');
        });
      });
    });
  } catch {
    return [];
  }
}

// ready = เปิดได้แล้ว, unknown = เช็กไม่ได้, late = รอนานเกินกำหนด
export async function waitForLink(host, { lookups, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const deadline = now() + LIMIT_MS;
  let silent = 0;
  while (now() < deadline) {
    const answers = await Promise.all(lookups.map((lookup) => lookup(host)));
    if (!answers.includes('missing')) {
      if (answers.includes('found')) return 'ready';
      silent += 1;
      if (!lookups.length || silent >= SILENT_ROUNDS) return 'unknown';
    } else silent = 0;
    await sleep(POLL_MS);
  }
  return 'late';
}
