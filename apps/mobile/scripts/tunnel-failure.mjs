// limited = ขอบ่อยเกินไป, retry = ล่มชั่วคราว, other = ต้องดู log
export function tunnelFailure(lines) {
  const status = lines.join('\n').match(/quick tunnel provisioning failed with status (\d+)/)?.[1];
  if (status === '429') return 'limited';
  if (status || lines.some((line) => line.includes('failed to request quick Tunnel') || line.includes('ยังต่อไม่ติด'))) return 'retry';
  return 'other';
}

// cloudflared ไม่บอกว่าต้องรอนานแค่ไหน ต้องถามเอง
export async function limitedSeconds() {
  try {
    const res = await fetch('https://api.trycloudflare.com/tunnel', { method: 'POST', signal: AbortSignal.timeout(5000) });
    return res.status === 429 ? Number(res.headers.get('retry-after')) || null : null;
  } catch {
    return null;
  }
}

export function limitedMessage(seconds, now = new Date()) {
  if (!seconds) return 'ขอลิงก์แชร์บ่อยเกินไป Cloudflare ให้รอก่อน ลองใหม่ในอีก 1 ชั่วโมง';
  const at = new Date(Math.ceil((now.getTime() + seconds * 1000) / 60_000) * 60_000);
  const clock = [at.getHours(), at.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
  return `ขอลิงก์แชร์บ่อยเกินไป Cloudflare ให้รอถึง ${clock} น. แล้วค่อยลองใหม่`;
}
