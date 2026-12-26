import { createContext, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Keyboard, Platform, type ScrollView, type TextInput } from 'react-native';
import { revealOffset } from '../lib/reveal';
import { prefersStill } from './motion';
import { measureOnScreen } from './screen';

type Input = ComponentRef<typeof TextInput>;
interface Typing { focus: (input: Input) => void; blur: (input: Input) => void; grow: (input: Input) => void }
export const TypingContext = createContext<Typing | null>(null);
export const useTyping = () => useContext(TypingContext);

// แตะช่องพิมพ์แล้วหน้าเลื่อนไปให้เห็นช่องนั้นทั้งกล่องเหนือแป้นพิมพ์ แตะช่องอื่นต่อก็เลื่อนตาม
export function useReveal(scroll: RefObject<ComponentRef<typeof ScrollView> | null>, top: number) {
  const offset = useRef(0);
  const input = useRef<Input | null>(null);
  const keyboard = useRef<number | null>(null);
  const [covered, setCovered] = useState(0);
  const header = useRef(top);
  useEffect(() => { header.current = top; }, [top]);

  const [reveal] = useState(() => (following = false) => {
    const view = scroll.current;
    const box = input.current;
    const content = view?.getInnerViewRef();
    const edge = keyboard.current;
    if (!view || !box || !content || edge === null) return;
    const native = view.getNativeScrollRef();
    if (native) measureOnScreen(native, (_x, start, _width, tall) => box.measureLayout(content, (_left, y, _w, height) => {
      if (input.current !== box) return;
      const to = revealOffset({ y, height }, { offset: offset.current, top: header.current, bottom: Math.min(tall, edge - start) }, following);
      if (to !== null) view.scrollTo({ y: to, animated: !prefersStill() });
    }));
  });

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const ios = Platform.OS === 'ios';
    const shown = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', ({ endCoordinates }) => {
      keyboard.current = endCoordinates.screenY;
      if (!input.current) return;
      if (ios) { reveal(); return; }
      // Android บางรุ่นไม่ย่อหน้าจอให้ เว้นที่ท้ายหน้าเท่าส่วนที่โดนบัง
      const native = scroll.current?.getNativeScrollRef();
      if (native) measureOnScreen(native, (_x, start, _width, tall) => setCovered(Math.max(0, start + tall - endCoordinates.screenY)));
      setTimeout(reveal, 60);
    });
    const hidden = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => { keyboard.current = null; setCovered(0); });
    return () => { shown.remove(); hidden.remove(); };
  }, [reveal, scroll]);

  const typing = useMemo<Typing>(() => ({
    focus: next => { input.current = next; reveal(); },
    blur: last => { if (input.current === last) input.current = null; },
    grow: which => { if (input.current === which) reveal(true); },
  }), [reveal]);
  return { typing, covered, offset };
}
