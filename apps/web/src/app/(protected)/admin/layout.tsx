import { Suspense, type ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { requireWebUser } from '@/lib/web-session';
import { PageSkeleton } from '@/components/skeleton';

// อ่าน session ใน component ข้างใน Suspense (Cache Components ห้าม await นอก Suspense)
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <main>
      <Suspense fallback={<PageSkeleton />}>
        <AdminOnly>{children}</AdminOnly>
      </Suspense>
    </main>
  );
}

async function AdminOnly({ children }: { children: ReactNode }) {
  const user = await requireWebUser();
  if (user.role !== 'admin') redirect('/me');
  return children;
}
