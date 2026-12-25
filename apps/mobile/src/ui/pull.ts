import { createContext } from 'react';
import type { Animated } from 'react-native';

// ระยะที่หน้าถูกดึงลง และขอบล่างของหัวหน้า ให้หัวอยู่กับที่และวงหมุนขึ้นใต้หัว
export const PullContext = createContext<{ y: Animated.Value; setHead: (bottom: number) => void } | null>(null);
