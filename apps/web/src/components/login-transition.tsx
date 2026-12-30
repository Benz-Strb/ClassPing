"use client";

import Image from 'next/image';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { centreOf, DROP_SIZE, findTarget, playEnter, playLeave, playReturn, returningFrom, type DropParts, type Logo, type Point } from "@/lib/login-drop";
import { useT } from "@/lib/i18n";
import { LoginBackdrop } from './login-backdrop';

type Scene =
  | { kind: 'enter'; logo: Logo; arrived: Promise<void>; covered: () => void }
  | { kind: 'leave'; from: Point; covered: () => void }
  | { kind: 'return'; from: Point; logo: Logo };

interface Transition {
  // เสร็จเมื่อฉากคลุมหน้าเดิมมิดแล้ว ทำขั้นต่อไปได้เลย
  enter: (logo: Element | null) => Promise<void>;
  leave: () => Promise<void>;
  arrive: () => void;
  land: (logo: Element | null) => void;
}

const GIVE_UP_MS = 15_000;
const TransitionContext = createContext<Transition>({ enter: async () => {}, leave: async () => {}, arrive: () => {}, land: () => {} });
export const useLoginTransition = () => useContext(TransitionContext);

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function LoginTransition({ children }: { children: ReactNode }) {
  const [scene, setScene] = useState<Scene | null>(null);
  const arrival = useRef<(() => void) | null>(null);

  const transition = useMemo<Transition>(() => ({
    async enter(element) {
      if (!element || still()) return;
      const logo = centreOf(element);
      const arrived = new Promise<void>((resolve) => { arrival.current = resolve; });
      await new Promise<void>((covered) => setScene({ kind: 'enter', logo, arrived, covered }));
    },
    async leave() {
      const target = still() ? null : findTarget();
      if (!target) return;
      await new Promise<void>((covered) => setScene({ kind: 'leave', from: target.at, covered }));
    },
    arrive() {
      arrival.current?.();
      arrival.current = null;
    },
    land(element) {
      const from = returningFrom();
      if (from && element) setScene({ kind: 'return', from, logo: centreOf(element) });
    },
  }), []);
  const finish = useCallback(() => {
    if (document.documentElement.dataset.returning) document.documentElement.dataset.returning = 'done';
    setScene(null);
  }, []);

  return (
    <TransitionContext.Provider value={transition}>
      <div className="auth-stage contents" data-leaving={scene?.kind === 'enter'}>{children}</div>
      {scene && <LoginDrop key={scene.kind} scene={scene} onDone={finish} />}
    </TransitionContext.Provider>
  );
}

function LoginDrop({ scene, onDone }: { scene: Scene; onDone: () => void }) {
  const t = useT();
  const cover = useRef<HTMLDivElement>(null);
  const [masked, setMasked] = useState(scene.kind === 'leave');

  // เริ่มก่อนวาดเฟรมแรก ไม่งั้นจะเห็นฉากเต็มจอแวบหนึ่ง
  useLayoutEffect(() => {
    const root = cover.current;
    if (!root) return;
    const stop = new AbortController();
    const part = (name: string) => root.querySelector<HTMLElement>(`[data-drop="${name}"]`)!;
    const parts: DropParts = {
      cover: root, backdrop: part('backdrop'), across: part('across'), up: part('up'),
      ball: part('ball'), skin: part('skin'), logo: part('logo'), wave: part('wave'),
    };
    const done = () => {
      if (stop.signal.aborted) return;
      if (scene.kind !== 'return') scene.covered();
      onDone();
    };
    // หน้าถัดไปไม่มาสักที ให้กลับไปเห็นหน้าจริงแทนการรอไม่จบ
    const giveUp = window.setTimeout(done, GIVE_UP_MS);
    if (scene.kind === 'enter') {
      playEnter(parts, stop.signal, { logo: scene.logo, arrived: scene.arrived, onCovered: scene.covered, onMask: setMasked }).then(done, done);
    } else if (scene.kind === 'leave') {
      // หุบเสร็จแล้วค้างไว้ จนกว่าหน้าเข้าสู่ระบบจะโหลดมาแทน
      playLeave(parts, stop.signal, { from: scene.from, onMask: setMasked }).then(() => { if (!stop.signal.aborted) scene.covered(); }, done);
    } else {
      playReturn(parts, stop.signal, { from: scene.from, logo: scene.logo }).then(done, done);
    }
    return () => {
      window.clearTimeout(giveUp);
      stop.abort();
    };
  }, [scene, onDone]);

  const centred = (size: number) => ({ width: size, height: size, left: -size / 2, top: -size / 2 });
  return (
    <div ref={cover} className="login-drop fixed inset-0 z-90 overflow-hidden" data-scene={scene.kind} data-burst={masked} role="status" aria-live="polite">
      <div data-drop="backdrop" className="absolute inset-0 opacity-0"><LoginBackdrop room={scene.kind === 'enter'} /></div>
      <div data-drop="across" className="absolute top-0 left-0">
        <div data-drop="up">
          <div data-drop="skin" className="absolute" style={centred(DROP_SIZE)}>
            <div data-drop="ball" className="login-drop-water size-full rounded-full opacity-0" />
          </div>
          <Image
            data-drop="logo"
            src="/login/classping-logo.png"
            alt=""
            width={116}
            height={116}
            unoptimized
            className="absolute max-w-none object-contain opacity-0"
            style={centred(scene.kind === 'leave' ? DROP_SIZE : scene.logo.size)}
          />
        </div>
      </div>
      <div data-drop="wave" className="login-drop-water absolute inset-0" hidden={!masked} />
      {scene.kind !== 'return' && <span className="sr-only">{t(scene.kind === 'enter' ? "กำลังเปิดหน้าแรก..." : "กำลังออก...")}</span>}
    </div>
  );
}

export function LoginArrival() {
  const { arrive } = useLoginTransition();
  useEffect(() => { arrive(); }, [arrive]);
  return null;
}
