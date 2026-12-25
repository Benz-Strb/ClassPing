// รูปมาจาก URL ชั่วคราวของ Supabase ไม่ต้องผ่าน next/image
export function Photo({ src, size, alt = "" }: { src: string; size: string; alt?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={`${size} rounded-xl bg-cp-bg-elevated object-cover`} />;
}
