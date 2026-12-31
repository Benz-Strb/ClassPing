import { LoginRoom } from './login-room';

// ผนังกับกระดานเปล่าเป็น CSS เห็นตั้งแต่เฟรมแรก คนกับของในห้องวาดตามมา
export function LoginBackdrop({ room = false }: { room?: boolean }) {
  return (
    <>
      <div className="signin-backdrop pointer-events-none absolute inset-0" aria-hidden="true" />
      {room && <LoginRoom cover />}
    </>
  );
}
