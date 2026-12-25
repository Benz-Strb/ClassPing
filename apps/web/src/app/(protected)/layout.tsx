import { ApplicationShell } from '@/components/application-shell';
import { cookies } from 'next/headers';
import { LangProvider } from '@/lib/i18n';
import { asLang, LANG_COOKIE } from '@/lib/translate';
import { requireWebUser } from '@/lib/web-session';
import { Suspense } from 'react';
import { ShellSkeleton } from '@/components/skeleton';

export default function ProtectedLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<ShellSkeleton />}>
    <ProtectedContent>{children}</ProtectedContent>
  </Suspense>;
}

async function ProtectedContent({ children }: { children: React.ReactNode }) {
  const user = await requireWebUser();
  const lang = asLang((await cookies()).get(LANG_COOKIE)?.value);
  return <LangProvider initial={lang}><ApplicationShell user={user}>{children}</ApplicationShell></LangProvider>;
}
