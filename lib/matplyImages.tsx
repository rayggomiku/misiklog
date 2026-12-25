import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ReactElement, ReactNode } from "react";
import { ImageResponse } from "next/og";
import { categoryLabel } from "@/lib/categories";
import { RATING_ANCHORS } from "@/lib/ratingGuide";
import { dongOf, formatRating, titleLines, type MatplyPlace, type MatplySnapshot } from "@/lib/matply";
import { FEED_SIZE, STICKER_SIZE, STORY_SAFE, STORY_SIZE, type ExportFile, type StickerVariant } from "@/lib/matplyExport";

/**
 * 맛플리 이미지 (서버 전용, next/og). 글자 크기·위치·색은 모두 여기서 고정한다 — 고를 수 있는 건 가게와 사진뿐.
 *  - 피드 표지·마지막 장·릴스 스티커 = 흰 메뉴판 / 스토리 = 영수증 / 가게 카드 = 사진을 꽉 채우고 글자를 바로 얹은 우표(소인)
 *  - 글꼴: Pretendard 하나 (제목·가게 이름 800, 나머지 600). 별점은 언제나 별표가 앞에
 *  - 로고: 앱 이름은 피드 마지막 장에만 작게
 *  - 협찬: 한 곳이라도 있으면 모든 이미지에 '협찬' (끄는 옵션 없음)
 */
const ORANGE = "#FF6900"; // Tailwind orange-500 = 앱 브랜드색 (별표에만)
const INK = "#141414";
const GRAY = "#525252";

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
/** 앞에서부터 사진이 있는 가게 max 곳 */
const loadPhotos = async (places: MatplyPlace[], max: number) =>
  (await Promise.all(places.filter((p) => p.photo_url).slice(0, max).map((p) => loadPhoto(p.photo_url)))).filter((v): v is string => !!v);

// ── 조각 ────────────────────────────────────────────────────

type Row = Pick<MatplyPlace, "name" | "road_address" | "address" | "rating" | "menu">;
const oneLine = { display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } as const;
const lengthOf = (s: string) => [...s].length;

const page = (style: Record<string, string | number>, children: ReactNode) => (
  <div style={{ display: "flex", width: "100%", height: "100%", position: "relative", fontFamily: "Pretendard", fontWeight: 600, color: INK, ...style }}>
    {children}
  </div>
);

/** ★ 4.4 — 아직 안 가 본 곳이면 '가고 싶은 곳'. 숫자는 같은 폭 칸에 넣어 세로줄을 맞춘다 (satori 는 tabular-nums 를 지원하지 않는다) */
function Stars({ rating, size, star = ORANGE }: { rating: number | null; size: number; star?: string }) {
  if (rating == null) return <div style={{ display: "flex", flexShrink: 0, fontSize: size * 0.7, lineHeight: 1.2 }}>가고 싶은 곳</div>;
  return (
    <div style={{ display: "flex", flexShrink: 0, alignItems: "center", fontSize: size, fontWeight: 800, lineHeight: 1.2 }}>
      <svg width={size * 0.84} height={size * 0.84} viewBox="0 0 24 24" style={{ marginRight: size * 0.18 }}>
        <path fill={star} d="M12 1.6l3.2 6.7 7.3 1-5.3 5.1 1.3 7.3L12 18.2l-6.5 3.5 1.3-7.3L1.5 9.3l7.3-1z" />
      </svg>
      {[...formatRating(rating)].map((c, i) => (
        <div key={i} style={{ display: "flex", justifyContent: "center", width: /\d/.test(c) ? size * 0.62 : size * 0.26 }}>{c}</div>
      ))}
    </div>
  );
}

const Sponsor = ({ size, light = false }: { size: number; light?: boolean }) => (
  <div style={{ display: "flex", flexShrink: 0, background: light ? "#fff" : INK, color: light ? INK : "#fff", fontSize: size, fontWeight: 800, padding: `${size * 0.24}px ${size * 0.55}px`, lineHeight: 1 }}>협찬</div>
);

/** 메뉴와 별점을 잇는 점선 */
const Leader = ({ bottom }: { bottom: number }) => (
  <div style={{ display: "flex", flex: 1, minWidth: 24, height: 5, overflow: "hidden", margin: `0 16px ${bottom}px` }}>
    <svg width="900" height="5" viewBox="0 0 900 5" style={{ flexShrink: 0 }}><path d="M3 2.5H900" stroke="#a3a3a3" strokeWidth="4" strokeLinecap="round" strokeDasharray="0.1 10" /></svg>
  </div>
);

/** 모서리를 오목하게 파낸 판 = 식당 메뉴판 테두리 */
const plate = (w: number, h: number, i: number, r: number) =>
  `M${i + r} ${i}H${w - i - r}A${r} ${r} 0 0 0 ${w - i} ${i + r}V${h - i - r}A${r} ${r} 0 0 0 ${w - i - r} ${h - i}H${i + r}A${r} ${r} 0 0 0 ${i} ${h - i - r}V${i + r}A${r} ${r} 0 0 0 ${i + r} ${i}Z`;

const Title = ({ title, size }: { title: string; size: number }) => (
  <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
    {titleLines(title).map((line, i) => (
      <div key={i} style={{ display: "flex", fontSize: size, fontWeight: 800, lineHeight: 1.2, letterSpacing: "-0.02em", whiteSpace: "nowrap" }}>{line}</div>
    ))}
  </div>
);
/** 메뉴를 적지 않은 가게는 가게 이름이 메뉴 자리에 온다 */
const subOf = (p: Row) => [p.menu ? p.name : null, dongOf(p)].filter(Boolean).join(", ");

// ── 피드 1080×1440 ───────────────────────────────────────────

function board(children: ReactNode, sponsored: boolean) {
  const { width: w, height: h } = FEED_SIZE;
  const rule = <div style={{ display: "flex", flex: 1, height: 3, background: INK }} />;
  return page({ background: "#fff" }, [
    <svg key="frame" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: "absolute", left: 0, top: 0 }}>
      <path d={plate(w, h, 40, 44)} fill="none" stroke={INK} strokeWidth="5" />
      <path d={plate(w, h, 53, 44)} fill="none" stroke={INK} strokeWidth="2" />
    </svg>,
    <div key="body" style={{ display: "flex", flexDirection: "column", position: "absolute", left: 112, top: 96, width: 856, height: 1252 }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        {rule}
        <div style={{ display: "flex", margin: "0 28px", fontSize: 40, lineHeight: 1 }}>{[..."차림표"].map((c) => <div key={c} style={{ display: "flex", margin: "0 10px" }}>{c}</div>)}</div>
        {rule}
      </div>
      {sponsored && <div style={{ display: "flex", justifyContent: "center", marginTop: 26 }}><Sponsor size={40} /></div>}
      {children}
    </div>,
  ]);
}
const MenuLine = ({ p }: { p: Row }) => (
  <div style={{ display: "flex", flexDirection: "column" }}>
    <div style={{ display: "flex", alignItems: "flex-end" }}>
      <div style={{ ...oneLine, maxWidth: 590, fontSize: 48, fontWeight: 800, lineHeight: 1.2 }}>{p.menu || p.name}</div>
      <Leader bottom={16} />
      <Stars rating={p.rating} size={48} />
    </div>
    <div style={{ ...oneLine, maxWidth: 856, fontSize: 30, lineHeight: 1.35, color: GRAY }}>{subOf(p) || " "}</div>
  </div>
);

function feedCover(s: MatplySnapshot) {
  return board([
    <div key="title" style={{ display: "flex", justifyContent: "center", marginTop: s.is_sponsored ? 22 : 46 }}><Title title={s.title} size={84} /></div>,
    <div key="by" style={{ display: "flex", justifyContent: "center", marginTop: 14, fontSize: 30, color: GRAY }}>{[s.nickname, `${s.place_total}곳`].filter(Boolean).join(" · ")}</div>,
    <div key="list" style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-around", margin: "22px 0" }}>{s.places.map((p) => <MenuLine key={p.id} p={p} />)}</div>,
    <div key="note" style={{ display: "flex", justifyContent: "center", fontSize: 30, color: GRAY }}>{s.places.some((p) => p.rating != null) ? `별점은 5점 만점, ${RATING_ANCHORS.base.score}부터 ${RATING_ANCHORS.base.label}이에요` : " "}</div>,
  ], s.is_sponsored);
}

/** 마지막 장: 맛플리에 담긴 가게 전체. 10곳이 넘으면 두 단 */
function feedLast(s: MatplySnapshot) {
  const all: Row[] = s.all_places ?? s.places;
  const rest = s.place_total - all.length;
  const per = Math.ceil(all.length / 2);
  return board([
    <div key="title" style={{ display: "flex", justifyContent: "center", marginTop: 26, fontSize: 48, fontWeight: 800, lineHeight: 1.3 }}>{s.title}</div>,
    all.length <= 10 ? (
      <div key="list" style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-around", margin: "14px 0" }}>{all.map((p, i) => <MenuLine key={i} p={p} />)}</div>
    ) : (
      <div key="list" style={{ display: "flex", flex: 1, justifyContent: "space-between", margin: "20px 0" }}>
        {[all.slice(0, per), all.slice(per)].map((col, c) => (
          <div key={c} style={{ display: "flex", flexDirection: "column", width: 404 }}>
            {col.map((p, i) => (
              <div key={i} style={{ display: "flex", alignItems: "flex-end", height: Math.min(84, (s.is_sponsored ? 930 : 1000) / per) }}>
                <div style={{ ...oneLine, maxWidth: 240, fontSize: 30, lineHeight: 1.2 }}>{p.name}</div>
                <Leader bottom={9} />
                <Stars rating={p.rating} size={30} />
              </div>
            ))}
          </div>
        ))}
      </div>
    ),
    <div key="foot" style={{ display: "flex", justifyContent: "space-between", fontSize: 30, color: GRAY }}>
      <div style={{ display: "flex" }}>{rest > 0 ? `외 ${rest}곳은 링크에서` : s.nickname ?? " "}</div>
      <div style={{ display: "flex" }}>스푼마크</div>
    </div>,
  ], s.is_sponsored);
}

/** 우표에 찍힌 소인 — 맛집 기준 3.0 을 넘은 가게에만 */
const Postmark = ({ color }: { color: string }) => (
  <div style={{ display: "flex", position: "absolute", right: 64, top: 72, width: 400, height: 190, transform: "rotate(-6deg)", color }}>
    <svg width="400" height="190" viewBox="0 0 420 200" fill="none" stroke={color} strokeWidth="6" style={{ position: "absolute", left: 0, top: 0 }}>
      {[52, 84, 116, 148].map((y) => <path key={y} d={`M4 ${y}q26 -18 52 0t52 0t52 0t48 0`} />)}
      <circle cx="312" cy="100" r="92" />
      <circle cx="312" cy="100" r="78" strokeWidth="3" />
    </svg>
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", position: "absolute", left: 207, top: 0, width: 180, height: 190 }}>
      <div style={{ display: "flex", fontSize: 48, fontWeight: 800, lineHeight: 1.1 }}>맛집</div>
      <div style={{ display: "flex", fontSize: 26, lineHeight: 1.2 }}>3.0부터</div>
    </div>
  </div>
);
function feedPlace(s: MatplySnapshot, p: MatplyPlace, photo: string | null) {
  const { width, height } = FEED_SIZE;
  const n = lengthOf(p.name);
  const nameSize = n <= 8 ? 120 : n <= 11 ? 90 : 76; // 12자부터는 두 줄까지
  return page({ background: "#E9EBEA", color: photo ? "#fff" : INK }, [
    photo
      // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
      ? <img key="photo" src={photo} width={width} height={height} style={{ position: "absolute", left: 0, top: 0, width, height, objectFit: "cover" }} />
      : <div key="word" style={{ display: "block", position: "absolute", left: 72, top: 440, width: 936, fontSize: 120, fontWeight: 800, lineHeight: 1.2, lineClamp: 2, wordBreak: "break-word" }}>{p.menu || categoryLabel(p.category)}</div>,
    photo && <div key="top" style={{ display: "flex", position: "absolute", left: 0, top: 0, width, height: 340, backgroundImage: "linear-gradient(to bottom, rgba(0,0,0,0.5), rgba(0,0,0,0))" }} />,
    photo && <div key="bottom" style={{ display: "flex", position: "absolute", left: 0, bottom: 0, width, height: 760, backgroundImage: "linear-gradient(to top, rgba(0,0,0,0.82), rgba(0,0,0,0.48) 50%, rgba(0,0,0,0))" }} />,
    p.rating != null && p.rating >= 3 && <Postmark key="mark" color={photo ? "#fff" : INK} />,
    s.is_sponsored && <div key="ad" style={{ display: "flex", position: "absolute", left: 72, top: 80 }}><Sponsor size={44} light={!!photo} /></div>,
    <div key="text" style={{ display: "flex", flexDirection: "column", position: "absolute", left: 72, bottom: 80, width: 936 }}>
      <div style={{ ...oneLine, width: 936, fontSize: 40, lineHeight: 1.3 }}>{[dongOf(p), p.menu].filter(Boolean).join(" · ") || " "}</div>
      <div style={{ display: "block", width: 936, fontSize: nameSize, fontWeight: 800, lineHeight: 1.18, letterSpacing: "-0.03em", lineClamp: 2, wordBreak: "break-word" }}>{p.name}</div>
      <div style={{ display: "flex", alignItems: "center", marginTop: 18 }}>
        <Stars rating={p.rating} size={72} />
        {p.memo && <div style={{ display: "block", flex: 1, marginLeft: 32, fontSize: 38, lineHeight: 1.35, lineClamp: 2, wordBreak: "break-word" }}>{p.memo}</div>}
      </div>
    </div>,
  ]);
}

// ── 스토리 1080×1920 = 영수증 ──────────────────────────────────

/** 위아래를 톱니로 뜯은 종이 */
function paper(w: number, h: number) {
  const [half, d] = [18, 18];
  const n = w / half;
  const top = Array.from({ length: n + 1 }, (_, i) => `${i * half} ${i % 2 ? 0 : d}`);
  const bottom = Array.from({ length: n + 1 }, (_, i) => `${w - i * half} ${i % 2 ? h : h - d}`);
  return `M${[...top, ...bottom].join("L")}Z`;
}
/** 장식용 바코드 (읽히는 값 없음) */
function bars(seed: string, w: number) {
  let x = 0;
  const out: { x: number; w: number }[] = [];
  for (let i = 0; x < w - 11; i++) {
    const v = 2 + (Math.floor(Math.abs(Math.sin((seed.codePointAt(i % seed.length) ?? 7) + i * 7.3)) * 1000) % 4) * 3;
    out.push({ x, w: v });
    x += v + 7;
  }
  return out;
}
const Cut = () => (
  <svg width="788" height="4" viewBox="0 0 788 4" style={{ margin: "20px 0" }}><path d="M0 2H788" stroke="#737373" strokeWidth="4" strokeDasharray="12 8" /></svg>
);
const dateOf = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString().slice(0, 10).replaceAll("-", "."); // 한국 날짜

/** 글자는 안전 영역(위 269 · 아래 672 · 좌우 65) 안에만. 바코드·사진은 가려져도 된다 */
function story(s: MatplySnapshot, photos: string[], date: string) {
  const { width, height } = STORY_SIZE;
  const [left, w] = [90, 900];
  const inner = 788;
  const rows: Row[] | null = s.all_places ?? (s.places.length === s.place_total ? s.places : null);
  const rated = rows?.flatMap((p) => (p.rating != null ? [Number(p.rating)] : [])) ?? [];
  const average = rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : null;
  const rest = s.place_total - s.places.length;
  const paperHeight = photos.length ? 1650 : 1260;
  const photoWidth = (inner - 14 * (photos.length - 1)) / (photos.length || 1);
  const between = { display: "flex", justifyContent: "space-between", alignItems: "center" } as const;
  return page({ background: "#C9CDCB" }, [
    <svg key="paper" width={w} height={paperHeight} viewBox={`0 0 ${w} ${paperHeight}`} style={{ position: "absolute", left, top: 150 }}><path d={paper(w, paperHeight)} fill="#fff" /></svg>,
    <div key="head" style={{ display: "flex", justifyContent: "center", position: "absolute", left: 0, top: 200, width, fontSize: 40, lineHeight: 1 }}>{[..."영수증"].map((c) => <div key={c} style={{ display: "flex", margin: "0 10px" }}>{c}</div>)}</div>,
    <div key="body" style={{ display: "flex", flexDirection: "column", position: "absolute", left: left + 56, top: STORY_SAFE.top, width: inner, height: height - STORY_SAFE.top - STORY_SAFE.bottom }}>
      {s.is_sponsored && <div style={{ display: "flex", justifyContent: "center", marginBottom: 8 }}><Sponsor size={36} /></div>}
      <Title title={s.title} size={56} />
      <div style={{ ...between, marginTop: 12, fontSize: 28, color: GRAY }}>
        <div style={{ ...oneLine, maxWidth: 560 }}>{s.nickname ? `담은 사람 ${s.nickname}` : "맛플리"}</div>
        <div style={{ display: "flex" }}>{dateOf(date)}</div>
      </div>
      <Cut />
      <div style={{ ...between, fontSize: 28, color: GRAY }}><div style={{ display: "flex" }}>메뉴</div><div style={{ display: "flex" }}>별점</div></div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-around" }}>
        {s.places.map((p) => (
          <div key={p.id} style={{ display: "flex", flexDirection: "column" }}>
            <div style={between}>
              <div style={{ ...oneLine, maxWidth: 580, fontSize: 40, fontWeight: 800, lineHeight: 1.2 }}>{p.menu || p.name}</div>
              <Stars rating={p.rating} size={40} star={INK} />
            </div>
            <div style={{ ...oneLine, maxWidth: inner, fontSize: 28, lineHeight: 1.2, color: GRAY }}>{subOf(p) || " "}</div>
          </div>
        ))}
      </div>
      {rest > 0 && <div style={{ display: "flex", fontSize: 28, lineHeight: 1.2, color: GRAY }}>{`외 ${rest}곳`}</div>}
      <Cut />
      <div style={{ ...between, fontSize: 40, lineHeight: 1.2 }}><div style={{ display: "flex" }}>합계</div><div style={{ display: "flex" }}>{`${s.place_total}곳`}</div></div>
      {average != null && <div style={{ ...between, fontSize: 40, fontWeight: 800 }}><div style={{ display: "flex" }}>평균 별점</div><Stars rating={average} size={56} star={INK} /></div>}
    </div>,
    <svg key="bars" width={inner} height="84" viewBox={`0 0 ${inner} 84`} style={{ position: "absolute", left: left + 56, top: 1282 }}>{bars(s.title, inner).map((b) => <rect key={b.x} x={b.x} y="0" width={b.w} height="84" fill={INK} />)}</svg>,
    photos.length > 0 && (
      <div key="photos" style={{ display: "flex", justifyContent: "space-between", position: "absolute", left: left + 56, top: 1390, width: inner }}>
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
        {photos.map((src, i) => <img key={i} src={src} width={photoWidth} height={370} style={{ width: photoWidth, height: 370, objectFit: "cover" }} />)}
      </div>
    ),
  ]);
}

// ── 릴스 스티커 800×330 (판 바깥은 투명) ─────────────────────────

function sticker(s: MatplySnapshot, p: MatplyPlace, index: number, variant: StickerVariant) {
  const { width: w, height: h } = STICKER_SIZE;
  const name = variant === "hidden" ? "이름은 링크에" : p.name;
  const room = 684 - (variant === "rank" ? 88 : 0) - (s.is_sponsored ? 112 : 0);
  const size = Math.max(44, Math.min(76, Math.floor(room / (lengthOf(name) * 0.88))));
  return page({}, [
    <svg key="plate" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: "absolute", left: 0, top: 0 }}>
      <path d={plate(w, h, 0, 30)} fill="#fff" />
      <path d={plate(w, h, 15, 28)} fill="none" stroke={INK} strokeWidth="3" />
    </svg>,
    <div key="text" style={{ display: "flex", flexDirection: "column", justifyContent: "center", position: "absolute", left: 58, top: 30, width: 684, height: 270 }}>
      <div style={{ display: "flex", alignItems: "center", width: 684 }}>
        {variant === "rank" && <div style={{ display: "flex", flexShrink: 0, width: 68, height: 68, marginRight: 20, borderRadius: 34, background: INK, color: "#fff", alignItems: "center", justifyContent: "center", fontSize: 42, fontWeight: 800 }}>{index + 1}</div>}
        <div style={{ ...oneLine, flex: 1, fontSize: size, fontWeight: 800, lineHeight: 1.25, letterSpacing: "-0.03em" }}>{name}</div>
        {s.is_sponsored && <div style={{ display: "flex", marginLeft: 16 }}><Sponsor size={36} /></div>}
      </div>
      <div style={{ ...oneLine, width: 684, fontSize: 36, lineHeight: 1.3, color: GRAY }}>{dongOf(p) || " "}</div>
      <div style={{ display: "flex", alignItems: "flex-end", marginTop: 14, width: 684 }}>
        <div style={{ ...oneLine, maxWidth: 410, fontSize: 50, lineHeight: 1.2 }}>{p.menu || categoryLabel(p.category)}</div>
        <Leader bottom={17} />
        <Stars rating={p.rating} size={52} />
      </div>
    </div>,
  ]);
}

// ── 바깥에서 부르는 함수 ───────────────────────────────────────

/** 스냅샷 + 파일 이름 → PNG. 없는 장이면 null. madeAt = 이미지를 만든 시각 (영수증 날짜) */
export async function renderExport(s: MatplySnapshot, file: ExportFile, madeAt: string, headers?: Record<string, string>) {
  if (file.kind === "sticker") {
    const p = s.places[file.index - 1];
    return p ? toImage(sticker(s, p, file.index - 1, file.variant), STICKER_SIZE, headers) : null;
  }
  if (file.kind === "story") return toImage(story(s, await loadPhotos(s.places, 3), madeAt), STORY_SIZE, headers);
  if (file.page === 1) return toImage(feedCover(s), FEED_SIZE, headers);
  if (file.page === s.places.length + 2) return toImage(feedLast(s), FEED_SIZE, headers);
  const p = s.places[file.page - 2];
  return p ? toImage(feedPlace(s, p, await loadPhoto(p.photo_url)), FEED_SIZE, headers) : null;
}

/** 남의 맛플리 공유용 스토리: 만든 사람 이름을 넣고, 그 사람의 사진은 쓰지 않는다 */
export const renderSharedStory = (s: MatplySnapshot, madeAt: string, headers?: Record<string, string>) =>
  toImage(story({ ...s, nickname: s.nickname ?? "스푼마크 회원" }, [], madeAt), STORY_SIZE, headers);

export const OG_SIZE = { width: 1200, height: 630 };
/** 카카오톡 · DM 링크 미리보기: 앱과 같은 액자 + 제목. 볼 수 없는 맛플리면 이름만 */
export async function renderOg(s: MatplySnapshot | null) {
  const photos = s ? await loadPhotos(s.places, 4) : [];
  const words = s?.places.filter((p) => !p.photo_url).map((p) => p.menu || p.name) ?? [];
  const [cw, ch] = [180, 240];
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  const picture = (src: string, w: number, h: number) => <img src={src} width={w} height={h} style={{ width: w, height: h, objectFit: "cover", borderRadius: 6 }} />;
  return toImage(
    page({ background: "#fff", alignItems: "center", padding: "0 72px" }, [
      s && (
        <div key="frame" style={{ display: "flex", flexWrap: "wrap", flexShrink: 0, justifyContent: "space-between", alignContent: "space-between", width: cw * 2 + 18, height: ch * 2 + 18, padding: 6, marginRight: 64, background: "#D1D5DB", borderRadius: 12 }}>
          {photos.length === 1 ? picture(photos[0], cw * 2 + 6, ch * 2 + 6) : [0, 1, 2, 3].map((i) => (
            <div key={i} style={{ display: "flex", width: cw, height: ch, background: "#fff", borderRadius: 6, alignItems: "center", justifyContent: "center", padding: photos[i] ? 0 : 12 }}>
              {photos[i] ? picture(photos[i], cw, ch) : <div style={{ display: "block", fontSize: 26, color: GRAY, textAlign: "center", lineClamp: 3, wordBreak: "break-word" }}>{words[i - photos.length] ?? `가게 ${s.place_total}곳`}</div>}
            </div>
          ))}
        </div>
      ),
      <div key="text" style={{ display: "flex", flexDirection: "column", flex: 1, alignItems: "flex-start" }}>
        {s?.is_sponsored && <div style={{ display: "flex", marginBottom: 20 }}><Sponsor size={34} /></div>}
        {titleLines(s?.title ?? "맛플리").map((line, i) => <div key={i} style={{ display: "flex", fontSize: 68, fontWeight: 800, lineHeight: 1.25, letterSpacing: "-0.03em", whiteSpace: "nowrap" }}>{line}</div>)}
        <div style={{ display: "flex", marginTop: 20, fontSize: 32, color: GRAY }}>{s ? `${s.nickname ?? "스푼마크 회원"} · ${s.place_total}곳` : "스푼마크"}</div>
      </div>,
    ]),
    OG_SIZE,
  );
}
