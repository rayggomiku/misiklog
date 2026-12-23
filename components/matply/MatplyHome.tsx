"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, Navigation, Plus, Sticker } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loginHref } from "@/lib/loginNext";
import { fetchMatplies, isMatplyMissing, PAGE_SIZE, type MatplyCard, type MatplyScope } from "@/lib/matply";
import { stepInfo, syncMyTown, type MyTown } from "@/lib/myTown";
import type { OtherRegion } from "@/lib/otherRegion";
import MyTownSheet from "@/components/home/MyTownSheet";
import OtherRegionSheet from "@/components/home/OtherRegionSheet";
import { EmptyState, MatplyCardItem, MatplyHeader, PRIMARY, useMyId } from "@/components/matply/ui";

type Tab = "browse" | "mine";

/** 맛플리 홈: [둘러보기](기본) · [내 맛플리] + 만들기 버튼 */
export default function MatplyHome() {
  const [tab, setTab] = useState<Tab>("browse");
  const myId = useMyId();

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") !== "mine") return;
    // 주소는 브라우저에서만 읽을 수 있어 처음 한 번 맞춘다
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab("mine");
  }, []);
  function select(next: Tab) {
    setTab(next);
    window.history.replaceState(null, "", next === "mine" ? "/matply?tab=mine" : "/matply");
  }

  return (
    <div className="min-h-full bg-white pb-6">
      <MatplyHeader
        title="맛플리"
        fallback="/"
        right={
          <Link href="/matply/new" className="mr-2 flex h-10 items-center gap-1 rounded-full bg-orange-500 pl-3 pr-4 text-sm font-bold text-white active:bg-orange-600">
            <Plus size={17} /> 만들기
          </Link>
        }
      />
      <div role="tablist" aria-label="맛플리" className="sticky top-14 z-20 flex border-b border-gray-100 bg-white px-2">
        {([["browse", "둘러보기"], ["mine", "내 맛플리"]] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => select(key)}
            className={`relative h-12 flex-1 text-[15px] ${tab === key ? "font-bold text-gray-900" : "font-medium text-gray-500"}`}
          >
            {label}
            {tab === key && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-gray-900" aria-hidden />}
          </button>
        ))}
      </div>
      {tab === "browse" ? <Browse myId={myId} /> : <Mine myId={myId} onBrowse={() => select("browse")} />}
    </div>
  );
}

type ListState = { items: MatplyCard[]; more: boolean } | "loading" | "error" | "missing";
const GRID = "grid grid-cols-2 gap-x-3 gap-y-6 px-5";

function CardSkeletons() {
  return (
    <div className={GRID} role="status" aria-label="불러오는 중">
      {[0, 1, 2, 3].map((i) => <div key={i} className="aspect-[3/4] animate-pulse rounded-2xl bg-gray-100" />)}
    </div>
  );
}
const LoadFailed = ({ missing, onRetry }: { missing: boolean; onRetry: () => void }) =>
  missing ? (
    <EmptyState title="맛플리를 준비하고 있어요" body="조금만 기다려 주세요." />
  ) : (
    <EmptyState title="맛플리를 불러오지 못했어요">
      <button type="button" onClick={onRetry} className="mt-4 h-11 rounded-xl border border-gray-300 px-5 text-sm font-semibold active:bg-gray-50">다시 시도</button>
    </EmptyState>
  );

type Area = { mode: "all" } | { mode: "town"; town: MyTown } | { mode: "other"; region: OtherRegion };
const centerOf = (a: Area) =>
  a.mode === "all" ? null : a.mode === "town" ? { lat: a.town.lat, lng: a.town.lng, km: stepInfo(a.town.step).km } : a.region;

function Browse({ myId }: { myId: string | null | undefined }) {
  /** undefined = 저장된 동네 확인 중 */
  const [area, setArea] = useState<Area | undefined>(undefined);
  const [town, setTown] = useState<MyTown | null>(null);
  const [sheet, setSheet] = useState<"town" | "other" | null>(null);
  const [popular, setPopular] = useState<ListState>("loading");
  const [social, setSocial] = useState<{ kind: "following" | "team"; items: MatplyCard[] } | null>(null);
  const [reload, setReload] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let cancelled = false;
    syncMyTown().then((t) => {
      if (cancelled) return;
      setTown(t);
      setArea(t ? { mode: "town", town: t } : { mode: "all" });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!area) return;
    let cancelled = false;
    fetchMatplies(createClient(), "popular", { area: centerOf(area) })
      .then((items) => !cancelled && setPopular({ items, more: items.length === PAGE_SIZE }))
      .catch((e) => {
        console.error("[matply] 둘러보기 조회 실패", e);
        if (!cancelled) setPopular(isMatplyMissing(e) ? "missing" : "error");
      });
    return () => {
      cancelled = true;
    };
  }, [area, reload]);

  // 팔로우한 사람의 새 맛플리 → 없으면 스푼마크 팀이 고른 맛플리
  useEffect(() => {
    if (myId === undefined) return;
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const following = myId ? await fetchMatplies(supabase, "following", { limit: 10 }) : [];
      const next = following.length
        ? { kind: "following" as const, items: following }
        : { kind: "team" as const, items: await fetchMatplies(supabase, "team", { limit: 10 }) };
      if (!cancelled) setSocial(next);
    })().catch((e) => console.warn("[matply] 추천 조회 실패", e?.message));
    return () => {
      cancelled = true;
    };
  }, [myId]);

  function pick(next: Area) {
    setPopular("loading");
    setArea(next);
  }
  async function loadMore() {
    if (typeof popular === "string" || loadingMore || !area) return;
    setLoadingMore(true);
    try {
      const items = await fetchMatplies(createClient(), "popular", { area: centerOf(area), offset: popular.items.length });
      const seen = new Set(popular.items.map((m) => m.id));
      setPopular({ items: [...popular.items, ...items.filter((m) => !seen.has(m.id))], more: items.length === PAGE_SIZE });
    } catch (e) {
      console.error("[matply] 더 보기 실패", e);
    }
    setLoadingMore(false);
  }

  const chip = (on: boolean) =>
    `flex h-10 shrink-0 items-center gap-1 rounded-full border px-4 text-sm ${on ? "border-gray-900 bg-gray-900 font-bold text-white" : "border-gray-200 text-gray-700 active:bg-gray-50"}`;

  return (
    <>
      <div className="flex gap-2 overflow-x-auto px-5 py-3.5 [scrollbar-width:none]" role="group" aria-label="동네 고르기">
        <button type="button" aria-pressed={area?.mode === "all"} onClick={() => pick({ mode: "all" })} className={chip(area?.mode === "all")}>전체</button>
        <button
          type="button"
          aria-pressed={area?.mode === "town"}
          onClick={() => (town && area?.mode !== "town" ? pick({ mode: "town", town }) : setSheet("town"))}
          className={chip(area?.mode === "town")}
        >
          {town?.dong ?? "우리 동네"} <ChevronDown size={15} />
        </button>
        <button type="button" aria-pressed={area?.mode === "other"} onClick={() => setSheet("other")} className={chip(area?.mode === "other")}>
          {area?.mode === "other" ? area.region.name : "다른 지역"} <ChevronDown size={15} />
        </button>
      </div>

      {social && social.items.length > 0 && (
        <section className="pb-7">
          <h2 className="px-5 pb-3 text-lg font-extrabold">{social.kind === "following" ? "팔로우한 사람의 새 맛플리" : "스푼마크 팀이 고른 맛플리"}</h2>
          <ul className="flex gap-3 overflow-x-auto px-5 [scrollbar-width:none] [&>li]:w-36 [&>li]:shrink-0">
            {social.items.map((m) => <MatplyCardItem key={m.id} m={m} />)}
          </ul>
        </section>
      )}

      <h2 className="px-5 pb-3 text-lg font-extrabold">많이 담은 맛플리</h2>
      {popular === "loading" ? (
        <CardSkeletons />
      ) : typeof popular === "string" ? (
        <LoadFailed missing={popular === "missing"} onRetry={() => { setPopular("loading"); setReload((n) => n + 1); }} />
      ) : popular.items.length === 0 ? (
        <EmptyState title={area?.mode === "all" ? "아직 올라온 맛플리가 없어요" : "이 동네에는 아직 맛플리가 없어요"} body="아는 가게 3곳이면 첫 맛플리를 만들 수 있어요.">
          <Link href="/matply/new" className={`mt-5 ${PRIMARY}`}>맛플리 만들기</Link>
        </EmptyState>
      ) : (
        <>
          <ul className={GRID}>{popular.items.map((m) => <MatplyCardItem key={m.id} m={m} />)}</ul>
          {popular.more && (
            <button type="button" onClick={loadMore} disabled={loadingMore} className="mx-5 mt-6 h-12 w-[calc(100%-2.5rem)] rounded-xl border border-gray-200 text-sm font-semibold active:bg-gray-50 disabled:opacity-50">
              {loadingMore ? "불러오는 중…" : "더 보기"}
            </button>
          )}
        </>
      )}

      {sheet === "town" && (
        <MyTownSheet initial={town} onClose={() => setSheet(null)} onSaved={(t) => { setTown(t); setSheet(null); pick({ mode: "town", town: t }); }} />
      )}
      {sheet === "other" && (
        <OtherRegionSheet current={area?.mode === "other" ? area.region : null} onClose={() => setSheet(null)} onSelect={(region) => { setSheet(null); pick({ mode: "other", region }); }} />
      )}
    </>
  );
}

const MINE_TABS: { scope: Extract<MatplyScope, "mine" | "saved" | "draft">; label: string; empty: string }[] = [
  { scope: "mine", label: "만든", empty: "아직 올린 맛플리가 없어요" },
  { scope: "saved", label: "담은", empty: "아직 담은 맛플리가 없어요" },
  { scope: "draft", label: "임시저장", empty: "만들다 멈춘 맛플리가 없어요" },
];

function Mine({ myId, onBrowse }: { myId: string | null | undefined; onBrowse: () => void }) {
  const [scope, setScope] = useState<(typeof MINE_TABS)[number]["scope"]>("mine");
  const [state, setState] = useState<ListState>("loading");

  const load = useCallback((offset = 0) => fetchMatplies(createClient(), scope, { offset, limit: 50 }), [scope]);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!myId) return;
    let cancelled = false;
    load()
      .then((items) => !cancelled && setState({ items, more: items.length === 50 }))
      .catch((e) => {
        console.error("[matply] 내 맛플리 조회 실패", e);
        if (!cancelled) setState(isMatplyMissing(e) ? "missing" : "error");
      });
    return () => {
      cancelled = true;
    };
  }, [myId, load, reload]);

  if (myId === undefined) return <div className="pt-4"><CardSkeletons /></div>;
  if (myId === null) {
    return (
      <EmptyState title="로그인하면 내 맛플리가 모여요" body="만들기는 로그인하지 않아도 시작할 수 있어요.">
        <Link href={loginHref("/matply?tab=mine")} className={`mt-5 ${PRIMARY}`}>로그인하기</Link>
      </EmptyState>
    );
  }
  const loaded = typeof state === "string" ? null : state;
  const sum = (key: "like_count" | "direction_count" | "save_count") => loaded?.items.reduce((n, m) => n + (m[key] ?? 0), 0) ?? 0;

  return (
    <>
      <div className="flex gap-2 px-5 py-3.5" role="group" aria-label="내 맛플리 종류">
        {MINE_TABS.map((t) => (
          <button
            key={t.scope}
            type="button"
            aria-pressed={scope === t.scope}
            onClick={() => { if (scope !== t.scope) { setState("loading"); setScope(t.scope); } }}
            className={`h-10 rounded-full border px-4 text-sm ${scope === t.scope ? "border-gray-900 bg-gray-900 font-bold text-white" : "border-gray-200 text-gray-700 active:bg-gray-50"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {state === "loading" ? (
        <CardSkeletons />
      ) : !loaded ? (
        <LoadFailed missing={state === "missing"} onRetry={() => { setState("loading"); setReload((n) => n + 1); }} />
      ) : loaded.items.length === 0 ? (
        <EmptyState title={MINE_TABS.find((t) => t.scope === scope)!.empty}>
          {scope === "saved" ? (
            <button type="button" onClick={onBrowse} className={`mt-5 ${PRIMARY}`}>둘러보기</button>
          ) : (
            <Link href="/matply/new" className={`mt-5 ${PRIMARY}`}>맛플리 만들기</Link>
          )}
        </EmptyState>
      ) : (
        <>
          {scope === "mine" && (
            <dl className="mx-5 mb-5 grid grid-cols-3 divide-x divide-orange-100 rounded-2xl bg-orange-50 py-4 text-center">
              {([["좋아요", sum("like_count")], ["길찾기", sum("direction_count")], ["담은 사람", sum("save_count")]] as const).map(([label, n]) => (
                <div key={label} className="flex flex-col-reverse">
                  <dt className="mt-0.5 text-xs text-gray-600">{label}</dt>
                  <dd className="text-2xl font-extrabold text-gray-900">{n.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          )}
          <ul className={GRID}>
            {loaded.items.map((m) => (
              <MatplyCardItem key={m.id} m={m} href={scope === "draft" ? `/matply/${m.id}/edit` : undefined}>
                {scope === "mine" && (
                  <p className="mt-1 flex items-center gap-1 text-xs text-gray-500"><Navigation size={12} /> 길찾기 {m.direction_count ?? 0}</p>
                )}
                {/* 이미지를 뽑아 본 사람에게만 다음 게시물을 제안한다 */}
                {scope === "mine" && m.exported && m.top_place && (
                  <Link
                    href={`/matply/${m.id}/images?kind=sticker&place=${m.top_place.id}`}
                    className="mt-2 flex min-h-11 items-center gap-1.5 rounded-xl bg-orange-50 px-3 py-2 text-xs font-semibold leading-snug text-orange-700 active:bg-orange-100"
                  >
                    <Sticker size={16} className="shrink-0" />
                    <span className="min-w-0"><b className="font-extrabold">{m.top_place.name}</b> 길찾기 1위 · 스티커 만들기</span>
                  </Link>
                )}
              </MatplyCardItem>
            ))}
          </ul>
          {loaded.more && (
            <button
              type="button"
              onClick={async () => {
                const items = await load(loaded.items.length).catch(() => []);
                setState({ items: [...loaded.items, ...items], more: items.length === 50 });
              }}
              className="mx-5 mt-6 h-12 w-[calc(100%-2.5rem)] rounded-xl border border-gray-200 text-sm font-semibold active:bg-gray-50"
            >
              더 보기
            </button>
          )}
        </>
      )}
    </>
  );
}
