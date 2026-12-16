<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ROUTE_NAMES } from '@/shared/config/routeNames';
import { STORAGE_KEYS } from '@/shared/config/storageKeys';
import { DemoSetupScreen, useDemoSetup } from '@/features/demo-mode';
import { ensureShareFonts } from '@/shared/lib/share/shareFonts';
import WelcomeSlip from './ui/WelcomeSlip.vue';

/** Дольше шрифты не ждём: остаёмся на системных, чтобы текст не прыгал при подмене. */
const FONT_WAIT_MS = 450;

const router = useRouter();
const { showDemoSetup, demoError, startDemo, onDemoComplete, onDemoError } = useDemoSetup();

const ready = ref(false);
const ownType = ref(false);

onMounted(async () => {
  ownType.value = await Promise.race([
    ensureShareFonts().then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), FONT_WAIT_MS)),
  ]);
  ready.value = true;
});

// Без отметки guard вернёт со входа обратно сюда
function markOnboardingSeen() {
  localStorage.setItem(STORAGE_KEYS.HAS_SEEN_ONBOARDING, 'true');
}

function handleRegister() {
  markOnboardingSeen();
  router.push({ name: ROUTE_NAMES.LOGIN, query: { mode: 'register' } });
}

function handleLogin() {
  markOnboardingSeen();
  router.push({ name: ROUTE_NAMES.LOGIN });
}

function handleDemo() {
  markOnboardingSeen();
  startDemo();
}
</script>

<template>
  <main class="welcome" :class="{ 'is-ready': ready, 'own-type': ownType }">
    <div class="welcome__brand">
      <svg class="welcome__mark" viewBox="0 0 512 512" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="welcome-ring" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#c59b3f" />
            <stop offset="50%" stop-color="#e8c865" />
            <stop offset="100%" stop-color="#c59b3f" />
          </linearGradient>
        </defs>
        <rect width="512" height="512" rx="112" fill="#09090b" />
        <circle
          cx="256"
          cy="256"
          r="140"
          fill="none"
          stroke="url(#welcome-ring)"
          stroke-width="56"
        />
      </svg>
      <span>Ouro</span>
    </div>

    <div class="welcome__pitch">
      <h1>Куда ушли деньги и&nbsp;кто вам должен</h1>
      <p>Сфотографируйте чек. Ouro поделит его между друзьями и отметит, кто уже вернул.</p>
    </div>

    <div class="welcome__stage">
      <WelcomeSlip :play="ready" />
    </div>

    <div class="welcome__actions">
      <button type="button" class="welcome__btn welcome__btn--primary" @click="handleRegister">
        Создать аккаунт
      </button>
      <button
        type="button"
        class="welcome__btn welcome__btn--paper"
        :disabled="showDemoSetup"
        @click="handleDemo"
      >
        Попробовать демо
      </button>
      <p v-if="demoError" class="welcome__error" role="alert">{{ demoError }}</p>
      <p class="welcome__login">
        Уже есть аккаунт?
        <button type="button" @click="handleLogin">Войти</button>
      </p>
    </div>

    <DemoSetupScreen :visible="showDemoSetup" @complete="onDemoComplete" @error="onDemoError" />
  </main>
</template>

<style scoped>
/* Язык «расписки» из картинок шаринга: лист на разлинованном столе */
.welcome {
  --ground: #e6e9f0;
  --rule: rgba(20, 24, 40, 0.055);
  --paper: #ffffff;
  --ink: #141418;
  --ink-soft: #565b6b;
  --ink-faint: #767d8e;
  --hairline: #e2e6ec;
  --perf: #c6cdd9;
  --given: var(--color-debt-given);
  --given-text: var(--color-debt-given-text);
  --paid: var(--color-success);
  --bar: #c9cfdb;
  --bar-2: #dde1e9;
  --bar-3: #eceef3;
  --slip-shadow-near: rgba(43, 40, 82, 0.08);
  --slip-shadow: rgba(43, 40, 82, 0.13);
  --display: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, monospace;

  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  grid-template-areas: 'brand' 'pitch' 'stage' 'actions';
  row-gap: 18px;
  height: 100dvh;
  overflow: hidden;
  padding: calc(16px + var(--safe-area-inset-top)) calc(20px + var(--safe-area-inset-right))
    calc(14px + var(--safe-area-inset-bottom)) calc(20px + var(--safe-area-inset-left));
  background-color: var(--ground);
  background-image: repeating-linear-gradient(to bottom, transparent 0 27px, var(--rule) 27px 28px);
  color: var(--ink);
  font-family: var(--display);
  opacity: 0;
}

:where(.dark) .welcome {
  --ground: #09090b;
  --rule: rgba(255, 255, 255, 0.03);
  --paper: #1c1c20;
  --ink: #f4f4f6;
  --ink-soft: #a1a1aa;
  --ink-faint: #8b8b96;
  --hairline: #2c2c32;
  --perf: #46464f;
  --given-text: #fbbf24;
  --paid: #34d399;
  --bar: #4a4a53;
  --bar-2: #3a3a42;
  --bar-3: #2e2e35;
  --slip-shadow-near: rgba(0, 0, 0, 0.4);
  --slip-shadow: rgba(0, 0, 0, 0.45);
}

/* Свои шрифты — только если успели до показа, иначе подмена дёрнет вёрстку */
.welcome.own-type {
  --display: 'Golos Text', -apple-system, BlinkMacSystemFont, sans-serif;
  --mono: 'IBM Plex Mono', ui-monospace, SFMono-Regular, monospace;
}

.welcome.is-ready {
  opacity: 1;
  transition: opacity 200ms ease-out;
}

.welcome__brand,
.welcome__pitch,
.welcome__stage,
.welcome__actions {
  width: 100%;
  max-width: 440px;
  justify-self: center;
}

.welcome__brand {
  grid-area: brand;
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.welcome__mark {
  width: 26px;
  height: 26px;
  border-radius: 6px;
}

:where(.dark) .welcome__mark {
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.1);
}

.welcome__pitch {
  grid-area: pitch;
}

.welcome__pitch h1 {
  margin: 0;
  font-size: clamp(28px, 8.6vw, 38px);
  font-weight: 800;
  line-height: 1.04;
  letter-spacing: -0.03em;
  text-wrap: balance;
}

.welcome__pitch p {
  max-width: 34ch;
  margin: 10px 0 0;
  font-size: 15px;
  font-weight: 500;
  line-height: 1.45;
  color: var(--ink-soft);
}

.welcome__stage {
  grid-area: stage;
  container: welcome-stage / size;
  display: grid;
  place-items: center;
  min-height: 0;
}

.welcome__actions {
  grid-area: actions;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.welcome__btn {
  height: 52px;
  border-radius: 14px;
  font: inherit;
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.005em;
  transition:
    background-color 150ms ease,
    transform 120ms ease;
}

.welcome__btn:active:not(:disabled) {
  transform: scale(0.985);
}

.welcome__btn:disabled {
  opacity: 0.5;
}

.welcome__btn--primary {
  background: var(--color-primary);
  color: #fff;
  box-shadow: 0 6px 16px -8px var(--color-primary);
}

.welcome__btn--primary:active {
  background: var(--color-primary-pressed);
}

.welcome__btn--paper {
  background: var(--paper);
  color: var(--ink);
  box-shadow:
    0 1px 1px var(--slip-shadow-near),
    0 4px 10px -6px var(--slip-shadow);
}

.welcome button:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 3px;
}

.welcome__error {
  margin: 0;
  font-size: 13px;
  text-align: center;
  color: var(--color-danger);
}

.welcome__login {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: 0;
  font-size: 14px;
  color: var(--ink-soft);
}

.welcome__login button {
  min-height: 40px;
  padding: 0 4px;
  border-radius: 6px;
  font: inherit;
  font-weight: 600;
  color: var(--color-primary);
}

:where(.dark) .welcome__login button {
  color: var(--color-primary-hover);
}

/* Низкий экран: поясняющая строка уступает место записке */
@media (max-height: 620px) {
  .welcome {
    row-gap: 14px;
  }

  .welcome__pitch h1 {
    font-size: clamp(26px, 7.6vw, 30px);
  }

  .welcome__pitch p {
    display: none;
  }

  .welcome__btn {
    height: 48px;
  }
}

/* Две колонки: компьютер и телефон, повёрнутый набок */
@media (min-width: 1024px),
  (orientation: landscape) and (min-width: 640px) and (max-height: 520px) {
  .welcome {
    grid-template-columns: minmax(0, 500px) minmax(0, 400px);
    grid-template-rows: minmax(0, 1fr) auto auto auto minmax(0, 1fr);
    grid-template-areas:
      '. stage'
      'brand stage'
      'pitch stage'
      'actions stage'
      '. stage';
    column-gap: clamp(32px, 7vw, 128px);
    row-gap: 0;
    justify-content: center;
  }

  .welcome__brand,
  .welcome__pitch,
  .welcome__stage {
    max-width: none;
  }

  .welcome__pitch {
    margin: 16px 0 20px;
  }

  .welcome__actions {
    max-width: 340px;
    justify-self: start;
  }
}

@media (min-width: 1024px) and (min-height: 521px) {
  .welcome {
    padding: 40px 48px;
  }

  .welcome__pitch {
    margin: 28px 0 36px;
  }

  .welcome__pitch h1 {
    font-size: clamp(40px, 4.2vw, 56px);
  }

  .welcome__pitch p {
    display: block;
    margin-top: 16px;
    font-size: 17px;
  }
}
</style>
