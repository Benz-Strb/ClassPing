import { Suspense, type ReactNode } from 'react';
import { MainNavigation } from './main-navigation';
import { WebAccess } from './web-access';
import { LoginArrival } from './login-transition';
import type { Me } from '@/lib/types';

export function ApplicationShell({ children, user }: { children: ReactNode; user: Me | null }) {
  return (
    <WebAccess user={user}>
      <LoginArrival />
      <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-cp-bg lg:grid lg:grid-cols-[256px_minmax(0,1fr)]">
        <Suspense
          fallback={
            <nav aria-label="เมนูหลัก" className="border-b border-cp-border bg-cp-surface px-5 py-3.5 lg:border-r lg:border-b-0" aria-busy="true">
              ClassPing
            </nav>
          }
        >
          <MainNavigation />
        </Suspense>
        <div
          id="main-content"
          className="app-content min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain [&>main]:mx-auto [&>main]:w-full [&>main]:max-w-[1360px] [&>main]:p-4 [&>main]:sm:p-6 [&>main]:lg:p-10"
          tabIndex={-1}
        >
          {children}
        </div>
      </div>
    </WebAccess>
  );
}
