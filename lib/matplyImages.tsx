import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ReactElement, ReactNode } from "react";
import { ImageResponse } from "next/og";
import { dongOf, formatRating, titleLines, type MatplyPlace, type MatplySnapshot } from "@/lib/matply";
import { FEED_SIZE, STICKER_SIZE, STORY_SAFE, STORY_SIZE, type ExportFile, type StickerBoard, type StickerVariant } from "@/lib/matplyExport";

/**
 * 맛플리 이미지 (서버 전용, next/og). 글자 크기·위치·색은 모두 여기서 고정한다 — 고를 수 있는 건 가게와 사진뿐.
 *  - 글꼴: Pretendard 하나 (제목·가게 이름 800, 나머지 600)
 *  - 로고: 릴스 스티커 · 피드 표지에는 앱 이름을 넣지 않는다. '3.0 맛집선'이 그 역할을 한다
 *  - 협찬: 한 곳이라도 있으면 모든 이미지 맨 위에 '협찬' (끄는 옵션 없음)
 */
const ORANGE = "#FF6900"; // Tailwind orange-500 = 앱 브랜드색
const INK = "#171717"; // globals.css --foreground
const GRAY = "#6B7280";

const font = (name: string) => readFile(join(process.cwd(), "assets/fonts", name));
let fonts: Promise<[Buffer, Buffer]> | null = null;
const loadFonts = () => (fonts ??= Promise.all([font("Pretendard-ExtraBold.otf"), font("Pretendard-SemiBold.otf")]));

export async function toImage(element: ReactElement, size: { width: number; height: number }, headers?: Record<string, string>) {
  const [bold, semi] = await loadFonts();
  return new ImageResponse(element, {
    ...size,
    fonts: [
      { name: "Pretendard", data: bold as unknown as ArrayBuffer, weight: 800, style: "normal" },
      { name: "Pretendard", data: semi as unknown as ArrayBuffer, weight: 600, style: "normal" },
    ],
    headers,
  });
}

/** 우리 저장소 사진만 받아 그림에 넣는다. 지워졌거나 느리면 null → 글자 카드로 대신 */
export async function loadPhoto(url: string | null): Promise<string | null> {
  if (!url?.startsWith(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/review-photos/`)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000), cache: "no-store" });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/^image\/(jpeg|png)/.test(type)) return null;
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
  } catch {
    return null;
  }
}

// ── 조각 ────────────────────────────────────────────────────

/** 숫자를 같은 폭 칸에 넣어 세로줄을 맞춘다 (satori 는 tabular-nums 를 지원하지 않는다) */
function Num({ value, size, color }: { value: string; size: number; color: string }) {
  return (
    <div style={{ display: "flex", fontSize: size, fontWeight: 800, color, lineHeight: 1 }}>
      {[...value].map((c, i) => (
        <div key={i} style={{ display: "flex", justifyContent: "center", width: /\d/.test(c) ? size * 0.64 : size * 0.28 }}>{c}</div>
      ))}
    </div>
  );
}

/** 5칸 게이지 + 3.0 맛집선 */
function Gauge({ rating, width, color = ORANGE, track = "#E5E7EB", line = INK, label = true }: {
  rating: number; width: number; color?: string; track?: string; line?: string; label?: boolean;
}) {
  const h = Math.round(width * 0.05);
  const gap = Math.round(width * 0.014);
  const cell = (width - gap * 4) / 5;
  const x = cell * 3 + gap * 2.5;
  const text = Math.min(34, Math.max(20, h * 1.25));
  return (
    <div style={{ display: "flex", position: "relative", width, height: h * 2 + (label ? text * 1.5 : 0) }}>
      <div style={{ display: "flex", position: "absolute", left: 0, top: h * 0.5, gap }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} style={{ display: "flex", width: cell, height: h, background: track, borderRadius: h / 4, overflow: "hidden" }}>
            <div style={{ display: "flex", width: cell * Math.max(0, Math.min(1, rating - i)), height: h, background: color }} />
          </div>
        ))}
      </div>
      <div style={{ display: "flex", position: "absolute", left: x - 2.5, top: 0, width: 5, height: h * 2, background: line, borderRadius: 3 }} />
      {label && (
        <div style={{ display: "flex", position: "absolute", left: x - width * 0.25, top: h * 2 + text * 0.35, width: width * 0.5, justifyContent: "center", fontSize: text, fontWeight: 600, color: line, lineHeight: 1 }}>
          3.0 맛집선
        </div>
      )}
    </div>
  );
}

function Sponsor({ size = 34 }: { size?: number }) {
  return (
    <div style={{ display: "flex", alignSelf: "flex-start", background: INK, color: "#fff", border: "3px solid #fff", fontSize: size, fontWeight: 800, padding: `${size * 0.28}px ${size * 0.6}px`, borderRadius: size * 0.35, lineHeight: 1 }}>
      협찬
    </div>
  );
}

const oneLine = { display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } as const;
/** 가게 이름: 10자가 넘으면 한 단계 작게, 그래도 넘치면 말줄임표 */
const nameSize = (name: string, base: number) => ([...name].length > 10 ? Math.round(base * 0.76) : base);

/** 사진. 없으면 추천 메뉴(없으면 가게 이름)를 크게 쓴 오렌지 카드 */
function Photo({ src, text, width, height }: { src: string | null; text: string; width: number; height: number }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img src={src} width={width} height={height} style={{ width, height, objectFit: "cover" }} />;
  }
  const len = Math.max(2, Math.min(6, [...text].length));
  return (
    <div style={{ display: "flex", width, height, background: ORANGE, color: "#fff", alignItems: "center", justifyContent: "center", padding: width * 0.08 }}>
      <div style={{ display: "block", fontSize: Math.min((width * 0.8) / len, height * 0.34), fontWeight: 800, textAlign: "center", lineHeight: 1.15, wordBreak: "break-word", lineClamp: 2 }}>
        {text}
      </div>
    </div>
  );
}
const cardText = (p: MatplyPlace) => p.menu || p.name;

/** 표지 배경: 사진 4장이면 2×2, 1~3장이면 첫 사진 한 장 */
function Collage({ photos, text, width, height }: { photos: string[]; text: string; width: number; height: number }) {
  if (photos.length < 4) return <Photo src={photos[0] ?? null} text={photos[0] ? "" : text} width={width} height={height} />;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", width, height }}>
      {photos.slice(0, 4).map((src, i) => (
        <Photo key={i} src={src} text="" width={width / 2} height={height / 2} />
      ))}
    </div>
  );
}

const page = (style: Record<string, string | number>, children: ReactNode) => (
  <div style={{ display: "flex", width: "100%", height: "100%", position: "relative", fontFamily: "Pretendard", fontWeight: 600, color: INK, ...style }}>
    {children}
  </div>
);

function Title({ title, size, color = "#fff" }: { title: string; size: number; color?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {titleLines(title).map((line, i) => (
        <div key={i} style={{ display: "flex", fontSize: size, fontWeight: 800, color, lineHeight: 1.18, letterSpacing: "-0.03em", whiteSpace: "nowrap" }}>{line}</div>
      ))}
    </div>
  );
}

// ── 피드 1080×1440 ───────────────────────────────────────────

function feedCover(s: MatplySnapshot, photos: string[]) {
  const { width, height } = FEED_SIZE;
  return page({ background: ORANGE }, [
    <div key="bg" style={{ display: "flex", position: "absolute", left: 0, top: 0 }}>
      <Collage photos={photos} text="" width={width} height={height} />
    </div>,
    // 제목 띠는 늘 같은 자리 → 프로필 격자에서 이어져 보인다
    <div key="band" style={{ display: "flex", position: "absolute", left: 0, top: 520, width, height: 400, background: photos.length ? ORANGE : INK, padding: "0 72px", alignItems: "center", justifyContent: "space-between" }}>
      <Title title={s.title} size={104} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", color: "#fff", fontSize: 34 }}>
        <Num value={String(s.places.length)} size={88} color="#fff" />
        <div style={{ display: "flex", marginTop: 8 }}>곳</div>
      </div>
    </div>,
    s.is_sponsored && <div key="ad" style={{ display: "flex", position: "absolute", left: 60, top: 60 }}><Sponsor size={44} /></div>,
  ]);
}

function feedPlace(s: MatplySnapshot, p: MatplyPlace, index: number, photo: string | null) {
  return page({ background: "#fff", flexDirection: "column" }, [
    <div key="photo" style={{ display: "flex" }}><Photo src={photo} text={cardText(p)} width={1080} height={850} /></div>,
    <div key="no" style={{ display: "flex", position: "absolute", left: 60, top: 790, width: 120, height: 120, borderRadius: 60, background: ORANGE, border: "8px solid #fff", alignItems: "center", justifyContent: "center" }}>
      <Num value={String(index + 1)} size={60} color="#fff" />
    </div>,
    <div key="text" style={{ display: "flex", flexDirection: "column", padding: "84px 60px 0", width: 1080 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", flexDirection: "column", width: 700 }}>
          <div style={{ ...oneLine, width: 700, fontSize: nameSize(p.name, 76), fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.25 }}>{p.name}</div>
          <div style={{ ...oneLine, width: 700, fontSize: 36, color: GRAY, marginTop: 10 }}>{[dongOf(p), p.menu].filter(Boolean).join(" · ") || " "}</div>
        </div>
        {p.rating != null ? <Num value={formatRating(p.rating)} size={116} color={ORANGE} /> : <Want size={36} />}
      </div>
      {p.rating != null && <div style={{ display: "flex", marginTop: 30 }}><Gauge rating={p.rating} width={960} /></div>}
      {p.memo && <div style={{ display: "block", width: 960, fontSize: 42, lineHeight: 1.4, lineClamp: 2, marginTop: 24 }}>{p.memo}</div>}
    </div>,
    s.is_sponsored && <div key="ad" style={{ display: "flex", position: "absolute", left: 60, top: 60 }}><Sponsor size={44} /></div>,
  ]);
}

const Want = ({ size, dark = false }: { size: number; dark?: boolean }) => (
  <div style={{ display: "flex", fontSize: size, fontWeight: 800, color: dark ? "#fff" : ORANGE, border: `3px solid ${dark ? "#fff" : ORANGE}`, borderRadius: size, padding: `${size * 0.3}px ${size * 0.6}px`, lineHeight: 1, whiteSpace: "nowrap" }}>
    가고 싶은 곳
  </div>
);

/** 실제 지도 그림(타사 로고·저작권) 대신 좌표로 그린 위치 관계도. 겹치는 핀은 살짝 밀어낸다 */
export function pinLayout(places: { lat: number; lng: number }[], width: number, height: number, pad: number, gap: number) {
  const k = Math.cos((places.reduce((s, p) => s + p.lat, 0) / places.length) * (Math.PI / 180));
  const xs = places.map((p) => p.lng * k);
  const ys = places.map((p) => -p.lat);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((width - pad * 2) / (x1 - x0 || 1e-9), (height - pad * 2) / (y1 - y0 || 1e-9), 1e7);
  const pts = xs.map((x, i) => ({ x: width / 2 + (x - (x0 + x1) / 2) * scale, y: height / 2 + (ys[i] - (y0 + y1) / 2) * scale }));
  for (let round = 0; round < 60; round++) {
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        let dx = pts[j].x - pts[i].x;
        let dy = pts[j].y - pts[i].y;
        if (!dx && !dy) [dx, dy] = [Math.cos(j), Math.sin(j)];
        const d = Math.hypot(dx, dy);
        if (d >= gap) continue;
        const push = (gap - d) / 2 / d;
        pts[i].x -= dx * push; pts[i].y -= dy * push;
        pts[j].x += dx * push; pts[j].y += dy * push;
      }
    }
    for (const p of pts) {
      p.x = Math.min(width - pad, Math.max(pad, p.x));
      p.y = Math.min(height - pad, Math.max(pad, p.y));
    }
  }
  return pts;
}

function feedMap(s: MatplySnapshot) {
  const [w, h] = [960, 560];
  const pins = pinLayout(s.places, w, h, 80, 104);
  return page({ background: "#fff", flexDirection: "column", padding: 60 }, [
    s.is_sponsored && <div key="ad" style={{ display: "flex", marginBottom: 28 }}><Sponsor size={44} /></div>,
    <div key="map" style={{ display: "flex", position: "relative", width: w, height: h, background: "#FFF1E6", borderRadius: 40, overflow: "hidden" }}>
      {[0.2, 0.5, 0.8].map((r) => <div key={`h${r}`} style={{ display: "flex", position: "absolute", left: 0, top: h * r, width: w, height: 14, background: "#fff" }} />)}
      {[0.18, 0.46, 0.76].map((r) => <div key={`v${r}`} style={{ display: "flex", position: "absolute", left: w * r, top: 0, width: 14, height: h, background: "#fff" }} />)}
      {pins.map((p, i) => (
        <div key={i} style={{ display: "flex", position: "absolute", left: p.x - 44, top: p.y - 44, width: 88, height: 88, borderRadius: 44, background: ORANGE, border: "6px solid #fff", alignItems: "center", justifyContent: "center" }}>
          <Num value={String(i + 1)} size={44} color="#fff" />
        </div>
      ))}
    </div>,
    <div key="note" style={{ display: "flex", fontSize: 26, color: GRAY, marginTop: 16 }}>가게끼리의 위치를 간단히 나타낸 그림이에요</div>,
    <div key="list" style={{ display: "flex", flexDirection: "column", marginTop: 24 }}>
      {s.places.map((p, i) => (
        <div key={i} style={{ display: "flex", alignItems: "center", height: 98, width: 960 }}>
          <div style={{ display: "flex", width: 64 }}><Num value={String(i + 1)} size={42} color={ORANGE} /></div>
          <div style={{ ...oneLine, width: 500, fontSize: 44, fontWeight: 800 }}>{p.name}</div>
          <div style={{ ...oneLine, width: 220, fontSize: 32, color: GRAY }}>{dongOf(p) || " "}</div>
          <div style={{ display: "flex", width: 176, justifyContent: "flex-end" }}>
            {p.rating != null ? <Num value={formatRating(p.rating)} size={46} color={INK} /> : <div style={{ display: "flex", fontSize: 26, color: GRAY }}>가고 싶은 곳</div>}
          </div>
        </div>
      ))}
    </div>,
    <div key="logo" style={{ display: "flex", position: "absolute", left: 60, bottom: 50, width: 960, justifyContent: "space-between", fontSize: 30, color: GRAY }}>
      <div style={{ display: "flex" }}>지도와 길찾기는 링크에서</div>
      <div style={{ display: "flex", color: ORANGE, fontWeight: 800 }}>스푼마크</div>
    </div>,
  ]);
}

// ── 스토리 1080×1920 ─────────────────────────────────────────

/** 제목·목록은 안전 영역(위 269 · 아래 672 · 좌우 65) 안에만. 아래 빈 곳은 가려져도 되는 사진 */
function story(s: MatplySnapshot, photo: string | null, by: string | null) {
  const inner = STORY_SIZE.width - STORY_SAFE.side * 2;
  const photoTop = STORY_SIZE.height - STORY_SAFE.bottom;
  const row = Math.floor((s.is_sponsored ? 566 : 630) / Math.max(4, s.places.length));
  return page({ background: ORANGE }, [
    <div key="photo" style={{ display: "flex", position: "absolute", left: 0, top: photoTop }}>
      {photo
        ? <Photo src={photo} text="" width={1080} height={STORY_SAFE.bottom} />
        : (
          <div style={{ display: "flex", width: 1080, height: STORY_SAFE.bottom, background: INK, color: ORANGE, alignItems: "center", justifyContent: "center", fontSize: 150, fontWeight: 800, letterSpacing: "-0.03em" }}>
            <div style={{ ...oneLine, maxWidth: 950 }}>{s.places.find((p) => p.menu)?.menu ?? ""}</div>
          </div>
        )}
    </div>,
    <div key="body" style={{ display: "flex", flexDirection: "column", position: "absolute", left: STORY_SAFE.side, top: STORY_SAFE.top, width: inner, height: photoTop - STORY_SAFE.top }}>
      {s.is_sponsored && <div style={{ display: "flex", marginBottom: 14 }}><Sponsor size={30} /></div>}
      <Title title={s.title} size={92} />
      <div style={{ display: "flex", width: inner, justifyContent: "space-between", fontSize: 28, color: "#fff", marginTop: 10, height: 36 }}>
        <div style={{ display: "flex" }}>{by ? `${by} 님의 맛플리` : ""}</div>
        <div style={{ display: "flex", fontWeight: 800 }}>스푼마크</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: 14, background: "#fff", borderRadius: 36, padding: "4px 32px", width: inner }}>
        {s.places.map((p, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", height: row, borderTop: i ? "2px solid #F3F4F6" : "none" }}>
            <div style={{ display: "flex", width: 56 }}><Num value={String(i + 1)} size={38} color={ORANGE} /></div>
            <div style={{ display: "flex", flexDirection: "column", width: 480 }}>
              <div style={{ ...oneLine, width: 470, fontSize: nameSize(p.name, 42), fontWeight: 800 }}>{p.name}</div>
              <div style={{ ...oneLine, width: 470, fontSize: 25, color: GRAY }}>{[dongOf(p), p.menu].filter(Boolean).join(" · ") || " "}</div>
            </div>
            {p.rating != null ? (
              <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "flex-end" }}>
                <Gauge rating={p.rating} width={220} label={i === 0} />
                <div style={{ display: "flex", marginLeft: 20 }}><Num value={formatRating(p.rating)} size={50} color={INK} /></div>
              </div>
            ) : (
              <div style={{ display: "flex", flex: 1, justifyContent: "flex-end" }}><Want size={26} /></div>
            )}
          </div>
        ))}
      </div>
    </div>,
  ]);
}

// ── 릴스 스티커 720×460 (투명) ─────────────────────────────────

function sticker(s: MatplySnapshot, p: MatplyPlace, index: number, variant: StickerVariant, board: StickerBoard) {
  const hidden = variant === "hidden";
  const name = hidden ? "이름은 링크에" : p.name;
  const shadow = board === "clear" ? { textShadow: "0 3px 14px rgba(0,0,0,0.65)" } : {};
  return page({ color: "#fff", alignItems: "center", justifyContent: "center" }, [
    <div key="box" style={{ display: "flex", flexDirection: "column", justifyContent: "center", width: 720, height: 460, padding: "0 44px", borderRadius: 44, background: board === "dark" ? "rgba(23,23,23,0.86)" : "transparent", ...shadow }}>
      {s.is_sponsored && <div style={{ display: "flex", marginBottom: 18 }}><Sponsor size={30} /></div>}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: 632 }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          {variant === "rank" && (
            <div style={{ display: "flex", width: 80, height: 80, borderRadius: 24, background: ORANGE, alignItems: "center", justifyContent: "center", marginRight: 16 }}>
              <Num value={String(index + 1)} size={48} color="#fff" />
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ ...oneLine, width: variant === "rank" ? 350 : 430, fontSize: nameSize(name, variant === "rank" ? 50 : 58), fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.3 }}>{name}</div>
            <div style={{ ...oneLine, width: variant === "rank" ? 350 : 430, fontSize: 30, lineHeight: 1.4 }}>{[dongOf(p), p.menu].filter(Boolean).join(" · ") || " "}</div>
          </div>
        </div>
        {p.rating != null && <Num value={formatRating(p.rating)} size={96} color="#fff" />}
      </div>
      <div style={{ display: "flex", marginTop: 30 }}>
        {p.rating != null
          ? <Gauge rating={p.rating} width={632} track={board === "dark" ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.6)"} line="#fff" />
          : <Want size={32} dark />}
      </div>
    </div>,
  ]);
}

// ── 바깥에서 부르는 함수 ───────────────────────────────────────

/** 스냅샷 + 파일 이름 → PNG. 없는 장이면 null */
export async function renderExport(s: MatplySnapshot, file: ExportFile, headers?: Record<string, string>) {
  if (file.kind === "sticker") {
    const p = s.places[file.index - 1];
    return p ? toImage(sticker(s, p, file.index - 1, file.variant, file.board), STICKER_SIZE, headers) : null;
  }
  if (file.kind === "story") {
    const src = s.places.find((p) => p.photo_url)?.photo_url ?? null;
    return toImage(story(s, await loadPhoto(src), null), STORY_SIZE, headers);
  }
  if (file.page === 1) return toImage(feedCover(s, await loadPhotos(s.places)), FEED_SIZE, headers);
  if (file.page === s.places.length + 2) return toImage(feedMap(s), FEED_SIZE, headers);
  const p = s.places[file.page - 2];
  return p ? toImage(feedPlace(s, p, file.page - 2, await loadPhoto(p.photo_url)), FEED_SIZE, headers) : null;
}

/** 남의 맛플리 공유용 스토리: 만든 사람 이름을 넣고, 그 사람의 사진은 쓰지 않는다 */
export const renderSharedStory = (s: MatplySnapshot, headers?: Record<string, string>) =>
  toImage(story(s, null, s.nickname ?? "스푼마크 회원"), STORY_SIZE, headers);

const loadPhotos = async (places: MatplyPlace[]) =>
  (await Promise.all(places.filter((p) => p.photo_url).slice(0, 4).map((p) => loadPhoto(p.photo_url)))).filter((v): v is string => !!v);

export const OG_SIZE = { width: 1200, height: 630 };
/** 카카오톡 · DM 링크 미리보기: 맛플리 표지. 볼 수 없는 맛플리면 기본 그림 */
export async function renderOg(s: MatplySnapshot | null) {
  const photos = s ? await loadPhotos(s.places) : [];
  const { width, height } = OG_SIZE;
  return toImage(
    page({ background: ORANGE }, [
      <div key="bg" style={{ display: "flex", position: "absolute", left: 0, top: 0 }}><Collage photos={photos} text="" width={width} height={height} /></div>,
      <div key="band" style={{ display: "flex", position: "absolute", left: 0, top: 165, width, height: 300, background: photos.length ? ORANGE : INK, alignItems: "center", justifyContent: "space-between", padding: "0 64px" }}>
        <Title title={s?.title ?? "맛플리"} size={92} />
        <div style={{ display: "flex", color: "#fff", fontSize: 34 }}>{s ? `${s.place_total}곳 · ${s.nickname ?? "스푼마크 회원"}` : "스푼마크"}</div>
      </div>,
      s?.is_sponsored && <div key="ad" style={{ display: "flex", position: "absolute", left: 40, top: 40 }}><Sponsor size={40} /></div>,
    ]),
    OG_SIZE,
  );
}
