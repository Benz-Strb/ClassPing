"use client";

import Image from "next/image";
import { useState } from "react";

export function ProfileAvatar({ user, className, loginTarget }: { user: { fullName: string | null; email: string; avatarUrl?: string | null }; className: string; loginTarget?: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  return <span className={className} aria-hidden="true" data-login-target={loginTarget || undefined}>
    {user.avatarUrl && failedUrl !== user.avatarUrl
      ? <Image src={user.avatarUrl} alt="" width={56} height={56} unoptimized referrerPolicy="no-referrer" onError={() => setFailedUrl(user.avatarUrl!)} style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }} />
      : (user.fullName ?? user.email).trim().slice(0, 1).toUpperCase()}
  </span>;
}
