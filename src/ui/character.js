// Motor reutilizable del personaje anime definitivo (Mi Control Financiero — Etapa 6).
// Nunca deforma ni estira sprites; respeta exactamente las dimensiones y proporciones
// de cada spritesheet y permite incorporar nuevas animaciones de forma declarativa.

import { escapeHtml } from './utils.js';

export const CHARACTER_MASTER_SRC = './assets/character/character_master.png';

export const CHARACTER_ANIMATIONS = {
  idle: {
    id: 'idle',
    label: 'Reposo (respiración y parpadeo)',
    src: './assets/character/idle.png',
    sheetWidth: 1024,
    sheetHeight: 438,
    frames: 8,
    cols: 8,
    rows: 1,
    frameWidth: 128,
    frameHeight: 438,
    fps: 6,
    loop: true,
    available: true,
  },
  greeting: {
    id: 'greeting',
    label: 'Saludo y bienvenida',
    src: './assets/character/greeting.png',
    sheetWidth: 177,
    sheetHeight: 438,
    frames: 1,
    cols: 1,
    rows: 1,
    frameWidth: 177,
    frameHeight: 438,
    fps: 1,
    loop: false,
    available: true,
  },
  thinking: {
    id: 'thinking',
    label: 'Pensando y analizando',
    src: './assets/character/thinking.png',
    sheetWidth: 150,
    sheetHeight: 438,
    frames: 1,
    cols: 1,
    rows: 1,
    frameWidth: 150,
    frameHeight: 438,
    fps: 1,
    loop: false,
    available: true,
  },
  celebrating: {
    id: 'celebrating',
    label: 'Celebrando logros',
    src: './assets/character/celebrating.png',
    sheetWidth: 200,
    sheetHeight: 438,
    frames: 1,
    cols: 1,
    rows: 1,
    frameWidth: 200,
    frameHeight: 438,
    fps: 1,
    loop: false,
    available: true,
  },
  worried: {
    id: 'worried',
    label: 'Atento a alertas',
    src: './assets/character/worried.png',
    sheetWidth: 165,
    sheetHeight: 438,
    frames: 1,
    cols: 1,
    rows: 1,
    frameWidth: 165,
    frameHeight: 438,
    fps: 1,
    loop: false,
    available: true,
  },
  sleeping: {
    id: 'sleeping',
    label: 'Descansando (bloqueo activo)',
    src: './assets/character/sleeping.png',
    sheetWidth: 159,
    sheetHeight: 438,
    frames: 1,
    cols: 1,
    rows: 1,
    frameWidth: 159,
    frameHeight: 438,
    fps: 1,
    loop: false,
    available: true,
  },
};

export function resolveCharacterAnimation(requestedState = 'idle') {
  const entry = CHARACTER_ANIMATIONS[requestedState] || CHARACTER_ANIMATIONS.idle;
  if (entry.available) {
    return {
      requestedState: entry.id,
      activeAnimationId: entry.id,
      usesFallback: false,
      stateLabel: entry.label,
      ...entry,
    };
  }
  const fallback = CHARACTER_ANIMATIONS[entry.fallback || 'idle'] || CHARACTER_ANIMATIONS.idle;
  return {
    requestedState: entry.id,
    activeAnimationId: fallback.id,
    usesFallback: true,
    stateLabel: entry.label,
    src: fallback.src,
    sheetWidth: fallback.sheetWidth,
    sheetHeight: fallback.sheetHeight,
    frames: fallback.frames,
    cols: fallback.cols,
    rows: fallback.rows,
    frameWidth: fallback.frameWidth,
    frameHeight: fallback.frameHeight,
    fps: entry.id === 'sleeping' ? 3 : fallback.fps,
    loop: fallback.loop,
    available: fallback.available,
  };
}

export function getCharacterFrameStyle(anim, frameIndex = 0) {
  const cols = Math.max(1, anim.cols || 1);
  const rows = Math.max(1, anim.rows || 1);
  const totalFrames = Math.max(1, anim.frames || cols * rows);
  const safeIdx = ((frameIndex % totalFrames) + totalFrames) % totalFrames;
  const col = safeIdx % cols;
  const row = Math.floor(safeIdx / cols);
  const posX = cols > 1 ? (col / (cols - 1)) * 100 : 0;
  const posY = rows > 1 ? (row / (rows - 1)) * 100 : 0;

  return {
    backgroundImage: `url('${anim.src}')`,
    backgroundSize: `${cols * 100}% ${rows * 100}%`,
    backgroundPosition: `${posX.toFixed(4)}% ${posY.toFixed(4)}%`,
    aspectRatio: `${anim.frameWidth} / ${anim.frameHeight}`,
  };
}

export function renderCharacterSprite({
  state = 'idle',
  heightPx = 148,
  testId = 'character-sprite',
  className = '',
  showBadge = false,
  compact = false,
} = {}) {
  const anim = resolveCharacterAnimation(state);
  const initialStyle = getCharacterFrameStyle(anim, 0);
  const widthPx = Math.round((heightPx * anim.frameWidth) / anim.frameHeight);

  return `
    <div
      class="character-stage is-state-${escapeHtml(anim.requestedState)} ${compact ? 'is-compact' : ''} ${escapeHtml(className)}"
      data-testid="${escapeHtml(testId)}"
      data-character-state="${escapeHtml(anim.requestedState)}"
      data-animation-source="${escapeHtml(anim.src)}"
    >
      <div class="character-aura" aria-hidden="true"></div>
      <div
        class="character-sprite"
        data-character-sprite
        data-state="${escapeHtml(anim.requestedState)}"
        data-frames="${anim.frames}"
        data-cols="${anim.cols}"
        data-rows="${anim.rows}"
        data-fps="${anim.fps}"
        data-src="${escapeHtml(anim.src)}"
        style="height: ${heightPx}px; width: ${widthPx}px; aspect-ratio: ${initialStyle.aspectRatio}; background-image: ${initialStyle.backgroundImage}; background-size: ${initialStyle.backgroundSize}; background-position: ${initialStyle.backgroundPosition};"
        role="img"
        aria-label="Personaje virtual — ${escapeHtml(anim.stateLabel)}"
      ></div>
      ${
        showBadge
          ? `<span class="character-state-pill">${escapeHtml(anim.stateLabel)}</span>`
          : ''
      }
    </div>
  `;
}

class CharacterAnimatorController {
  constructor() {
    this._timerId = null;
    this._tick = 0;
    this._boundVisibility = false;
  }

  start() {
    if (typeof document === 'undefined') return;
    if (!this._boundVisibility) {
      this._boundVisibility = true;
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          this.stop();
        } else {
          this.start();
        }
      });
    }
    if (this._timerId !== null || document.hidden) return;

    this._timerId = setInterval(() => {
      const nodes = document.querySelectorAll('[data-character-sprite]');
      if (!nodes.length) return;
      this._tick += 1;
      for (const el of nodes) {
        const frames = Math.max(1, Number(el.dataset.frames) || 1);
        const cols = Math.max(1, Number(el.dataset.cols) || 1);
        const rows = Math.max(1, Number(el.dataset.rows) || 1);
        const fps = Math.max(1, Number(el.dataset.fps) || 6);
        const frameIdx = Math.floor((this._tick * fps) / 10) % frames;
        const col = frameIdx % cols;
        const row = Math.floor(frameIdx / cols);
        const posX = cols > 1 ? (col / (cols - 1)) * 100 : 0;
        const posY = rows > 1 ? (row / (rows - 1)) * 100 : 0;
        el.style.backgroundPosition = `${posX.toFixed(4)}% ${posY.toFixed(4)}%`;
      }
    }, 100);
  }

  stop() {
    if (this._timerId !== null) {
      clearInterval(this._timerId);
      this._timerId = null;
    }
  }
}

export const characterAnimator = new CharacterAnimatorController();
