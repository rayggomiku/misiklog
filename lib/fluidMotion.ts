/**
 * 손가락을 따라가는 시트 · 슬라이드용 작은 모션 도구 (라이브러리 없이).
 *  - animateSpring: 현재 위치 · 속도에서 출발하는 스프링 (도중에 잡으면 그 자리에서 멈추고 이어 받는다)
 *  - createVelocityTracker: 최근 100ms 움직임으로 손 뗄 때 속도(px/s) 계산
 *  - project: 손 뗄 때 속도로 "어디까지 갈지" 예측 (스크롤 감속과 같은 식)
 *  - rubberband: 끝을 넘어 당길수록 점점 덜 따라오는 고무줄 효과
 * 줄인 동작(prefers-reduced-motion) 설정이면 스프링은 바로 목표로 이동한다.
 */

export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export type SpringHandle = {
  stop: () => void;
  /** 지금 화면에 보이는 값 · 속도 — 도중에 잡을 때 여기서 이어 받는다 */
  readonly value: number;
  readonly velocity: number;
};

type SpringOptions = {
  from: number;
  to: number;
  /** 시작 속도 (px/s) — 손 뗄 때 속도를 넘기면 끊김 없이 이어진다 */
  velocity?: number;
  /** 목표에 다가가는 빠르기(초). 작을수록 빠름 */
  response?: number;
  /** 1 = 튕김 없음, 1 미만 = 살짝 튕김 */
  damping?: number;
  onUpdate: (value: number) => void;
  onComplete?: () => void;
};

export function animateSpring({ from, to, velocity = 0, response = 0.34, damping = 1, onUpdate, onComplete }: SpringOptions): SpringHandle {
  const state = { value: from, velocity, stopped: false, raf: 0 };
  const handle: SpringHandle = {
    stop: () => {
      state.stopped = true;
      cancelAnimationFrame(state.raf);
    },
    get value() {
      return state.value;
    },
    get velocity() {
      return state.velocity;
    },
  };

  if (prefersReducedMotion()) {
    state.value = to;
    state.velocity = 0;
    onUpdate(to);
    onComplete?.();
    return handle;
  }

  // 질량 1 기준: 강성 k = (2π/response)², 감쇠 c = 4π·damping/response
  const k = (2 * Math.PI / response) ** 2;
  const c = (4 * Math.PI * damping) / response;
  let last = performance.now();

  const step = (now: number) => {
    if (state.stopped) return;
    let dt = Math.min(0.064, (now - last) / 1000);
    last = now;
    while (dt > 0) {
      const h = Math.min(dt, 1 / 240);
      const a = -k * (state.value - to) - c * state.velocity;
      state.velocity += a * h;
      state.value += state.velocity * h;
      dt -= h;
    }
    if (Math.abs(state.value - to) < 0.5 && Math.abs(state.velocity) < 10) {
      state.value = to;
      state.velocity = 0;
      onUpdate(to);
      onComplete?.();
      return;
    }
    onUpdate(state.value);
    state.raf = requestAnimationFrame(step);
  };
  state.raf = requestAnimationFrame(step);
  return handle;
}

export function createVelocityTracker() {
  let samples: { p: number; t: number }[] = [];
  return {
    reset() {
      samples = [];
    },
    push(p: number, t = performance.now()) {
      samples.push({ p, t });
      samples = samples.filter((s) => t - s.t <= 100);
    },
    /** 최근 100ms 평균 속도 (px/s). 손을 멈췄다 떼면 0 */
    velocity(now = performance.now()) {
      const recent = samples.filter((s) => now - s.t <= 100);
      if (recent.length < 2) return 0;
      const a = recent[0];
      const b = recent[recent.length - 1];
      const dt = (b.t - a.t) / 1000;
      return dt > 0 ? (b.p - a.p) / dt : 0;
    },
  };
}

/** 속도 v(px/s)로 놓았을 때 더 미끄러질 거리. rate 0.99 = 시트·슬라이드용 (0.998 = 일반 스크롤) */
export function project(velocity: number, rate = 0.99) {
  return ((velocity / 1000) * rate) / (1 - rate);
}

/** 끝을 넘은 거리 overshoot 를 점점 줄여서 돌려준다 (dimension = 기준 크기) */
export function rubberband(overshoot: number, dimension: number, constant = 0.55) {
  const sign = Math.sign(overshoot);
  const o = Math.abs(overshoot);
  return (sign * (o * dimension * constant)) / (dimension + constant * o);
}
