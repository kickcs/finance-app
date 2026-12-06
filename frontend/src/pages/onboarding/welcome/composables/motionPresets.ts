import { MotionDirective } from '@vueuse/motion';

/**
 * `v-motion` нужен только странице приветствия, поэтому директива живёт здесь, а
 * не глобальным `MotionPlugin` в main.ts: тот тащил @vueuse/motion с popmotion в
 * стартовый бандл каждого запуска. В `<script setup>` импорт `vMotion` сам
 * регистрируется как `v-motion`.
 */
export const vMotion = MotionDirective();

export const SPRING_DEFAULT = { type: 'spring', stiffness: 200, damping: 20 } as const;
export const SPRING_GENTLE = { type: 'spring', stiffness: 180, damping: 20 } as const;
export const SPRING_BOUNCY = { type: 'spring', stiffness: 200, damping: 15 } as const;
