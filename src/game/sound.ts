/**
 * 레트로 감성 효과음 합성 모듈 (Web Audio API)
 *
 * - 외부 오디오 파일 없이 브라우저 내장 Web Audio API만으로
 *   따뜻하고 경쾌한 마림바·칩튠 감성의 마을 경영 효과음을 생성합니다.
 * - 음소거 설정은 localStorage에 자동 저장됩니다.
 */

const SOUND_STORAGE_KEY = 'townSimulation:sound:v1';

let audioCtx: AudioContext | null = null;
let mutedState: boolean = loadInitialMutedState();

function loadInitialMutedState(): boolean {
  try {
    const raw = window.localStorage.getItem(SOUND_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { muted?: boolean };
    return Boolean(parsed.muted);
  } catch {
    return false;
  }
}

function saveMutedState(muted: boolean): void {
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, JSON.stringify({ muted }));
  } catch {
    // 저장 공간 제한 시 조용히 무시
  }
}

function getAudioContext(): AudioContext | null {
  if (mutedState || typeof window === 'undefined') {
    return null;
  }

  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) {
      return null;
    }
    audioCtx = new Ctor();
  }

  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {
      // 사용자 제스처 이전 호출 시 무시
    });
  }

  return audioCtx;
}

/** 단일 음표 재생 헬퍼 (부드러운 어택과 자연스러운 감쇠 적용) */
function playTone(
  ctx: AudioContext,
  options: {
    freq: number;
    endFreq?: number;
    type?: OscillatorType;
    startOffset?: number;
    duration?: number;
    volume?: number;
  },
): void {
  const now = ctx.currentTime + (options.startOffset ?? 0);
  const duration = options.duration ?? 0.14;
  const volume = options.volume ?? 0.12;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  osc.type = options.type ?? 'triangle';
  osc.frequency.setValueAtTime(options.freq, now);
  if (options.endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, options.endFreq),
      now + duration,
    );
  }

  // 레트로 톤이 날카롭지 않도록 부드러운 로우패스 필터 적용
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(3400, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/** 현재 음소거 여부를 반환합니다. */
export function isSoundMuted(): boolean {
  return mutedState;
}

/** 음소거 상태를 설정하고 localStorage에 저장합니다. */
export function setSoundMuted(muted: boolean): void {
  mutedState = muted;
  saveMutedState(muted);
}

/** UI 버튼 클릭 — 가볍고 포근한 나무 팝 소리 */
export function playClickSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, {
    freq: 520,
    endFreq: 680,
    type: 'sine',
    duration: 0.06,
    volume: 0.075,
  });
}

/** 건물/도로 건설 — 쫀득하게 착지하며 통통 튀는 상승 2음 */
export function playBuildSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, {
    freq: 220,
    endFreq: 165,
    type: 'triangle',
    startOffset: 0,
    duration: 0.09,
    volume: 0.13,
  });
  playTone(ctx, {
    freq: 440,
    type: 'triangle',
    startOffset: 0.045,
    duration: 0.12,
    volume: 0.11,
  });
  playTone(ctx, {
    freq: 660,
    type: 'sine',
    startOffset: 0.1,
    duration: 0.16,
    volume: 0.11,
  });
}

/** 건물 철거 — 부드럽게 가라앉는 2음 */
export function playDemolishSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, {
    freq: 330,
    endFreq: 210,
    type: 'triangle',
    startOffset: 0,
    duration: 0.12,
    volume: 0.12,
  });
  playTone(ctx, {
    freq: 200,
    endFreq: 115,
    type: 'sine',
    startOffset: 0.08,
    duration: 0.18,
    volume: 0.11,
  });
}

/** 개별 코인 수금 — 맑고 반짝이는 레트로 코인 딩-동 */
export function playCollectSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, {
    freq: 987.77, // B5
    type: 'triangle',
    startOffset: 0,
    duration: 0.11,
    volume: 0.11,
  });
  playTone(ctx, {
    freq: 1318.51, // E6
    type: 'sine',
    startOffset: 0.075,
    duration: 0.22,
    volume: 0.12,
  });
}

/** 전체 수금 — 경쾌한 4음 코인 아르페지오 */
export function playCollectAllSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const notes = [783.99, 987.77, 1174.66, 1567.98]; // G5, B5, D6, G6
  notes.forEach((freq, idx) => {
    playTone(ctx, {
      freq,
      type: idx === notes.length - 1 ? 'sine' : 'triangle',
      startOffset: idx * 0.06,
      duration: idx === notes.length - 1 ? 0.28 : 0.13,
      volume: 0.11,
    });
  });
}

/** 건물 업그레이드 — 산뜻한 상승 3화음 */
export function playUpgradeSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
  notes.forEach((freq, idx) => {
    playTone(ctx, {
      freq,
      type: 'triangle',
      startOffset: idx * 0.07,
      duration: idx === notes.length - 1 ? 0.3 : 0.14,
      volume: 0.11,
    });
  });
}

/** 마을 레벨업 — 따뜻한 5음 축하 팡파르 */
export function playLevelUpSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const melody = [
    { freq: 523.25, t: 0, d: 0.12 }, // C5
    { freq: 659.25, t: 0.09, d: 0.12 }, // E5
    { freq: 783.99, t: 0.18, d: 0.12 }, // G5
    { freq: 1046.5, t: 0.28, d: 0.16 }, // C6
    { freq: 1318.51, t: 0.42, d: 0.36 }, // E6
  ];
  for (const n of melody) {
    playTone(ctx, {
      freq: n.freq,
      type: 'triangle',
      startOffset: n.t,
      duration: n.d,
      volume: 0.13,
    });
  }
}
