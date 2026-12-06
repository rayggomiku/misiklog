"use client";

import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { fetchFollowList, fetchFollowingIds, searchUsersByNickname, setFollow, type SocialUser } from "@/lib/social";
import UserListItem from "@/components/UserListItem";

export type FollowTab = "followers" | "following" | "search";
const TABS: { key: FollowTab; label: string }[] = [
  { key: "followers", label: "팔로워" },
  { key: "following", label: "팔로잉" },
  { key: "search", label: "친구 찾기" },
];

/**
 * 팔로워 / 팔로잉 목록 + 닉네임으로 친구 찾기 (전체 화면 시트).
 * 팔로우 상태가 바뀌면 onFollowingChange(+1 / -1) 로 마이페이지 수치를 바로 맞춘다.
 */
export default function FollowSheet({
  myId,
  initialTab,
  onClose,
  onFollowingChange,
}: {
  myId: string;
  initialTab: FollowTab;
  onClose: () => void;
  onFollowingChange: (delta: number) => void;
}) {
  const [tab, setTab] = useState<FollowTab>(initialTab);
  const [lists, setLists] = useState<{ followers?: SocialUser[]; following?: SocialUser[] }>({});
  const [followingIds, setFollowingIds] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [keyword, setKeyword] = useState("");
  /** 마지막 검색 결과와 그 검색어 (지금 입력과 다르면 아직 검색 중) */
  const [results, setResults] = useState<{ query: string; users: SocialUser[] } | null>(null);
  const query = keyword.trim();
  const [error, setError] = useState<string | null>(null);

  // 내가 팔로우 중인 사람 (버튼 상태용) — 한 번만
  useEffect(() => {
    fetchFollowingIds(createClient(), myId)
      .then(setFollowingIds)
      .catch((e) => {
        console.error("[FollowSheet] follows 조회 실패", e);
        setError("목록을 불러오지 못했어요.");
      });
  }, [myId]);

  // 탭별 목록 — 처음 열 때 한 번
  useEffect(() => {
    if (tab === "search" || lists[tab]) return;
    let cancelled = false;
    fetchFollowList(createClient(), myId, tab)
      .then((users) => !cancelled && setLists((l) => ({ ...l, [tab]: users })))
      .catch((e) => {
        console.error("[FollowSheet] 목록 조회 실패", e);
        if (!cancelled) setError("목록을 불러오지 못했어요.");
      });
    return () => {
      cancelled = true;
    };
  }, [tab, myId, lists]);

  // 닉네임 검색 (입력이 멈추고 0.3초 뒤)
  useEffect(() => {
    if (tab !== "search" || !query) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      searchUsersByNickname(createClient(), query, { excludeId: myId })
        .then((users) => !cancelled && setResults({ query, users }))
        .catch((e) => {
          console.error("[FollowSheet] 닉네임 검색 실패", e);
          if (!cancelled) setResults({ query, users: [] });
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, tab, myId]);

  async function toggle(user: SocialUser) {
    if (!followingIds || busy.has(user.id)) return;
    const follow = !followingIds.has(user.id);
    const apply = (on: boolean) =>
      setFollowingIds((s) => {
        const next = new Set(s);
        if (on) next.add(user.id);
        else next.delete(user.id);
        return next;
      });
    apply(follow);
    setBusy((s) => new Set(s).add(user.id));
    const err = await setFollow(createClient(), myId, user.id, follow);
    setBusy((s) => {
      const next = new Set(s);
      next.delete(user.id);
      return next;
    });
    if (err) {
      console.error("[FollowSheet] 팔로우 변경 실패", err);
      apply(!follow);
      setError(follow ? "팔로우하지 못했어요." : "팔로우를 취소하지 못했어요.");
      return;
    }
    setError(null);
    onFollowingChange(follow ? 1 : -1);
    // 새로 팔로우한 사람은 팔로잉 목록 맨 위에 추가.
    // 취소한 사람은 실수 시 바로 다시 누를 수 있게 이번에 열린 동안은 목록에 남겨 둔다.
    setLists((l) =>
      follow && l.following && !l.following.some((u) => u.id === user.id)
        ? { ...l, following: [user, ...l.following] }
        : l,
    );
  }

  // 검색 탭: 입력이 비면 null(안내 문구), 입력과 결과 검색어가 다르면 undefined(불러오는 중)
  const current =
    tab === "search" ? (!query ? null : results?.query === query ? results.users : undefined) : lists[tab];

  return (
    <div className="fixed inset-0 z-[60] mx-auto flex max-w-[430px] flex-col bg-white" role="dialog" aria-modal aria-label="팔로우 목록">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-gray-100 px-3">
        <button
          type="button"
          onClick={onClose}
          aria-label="닫기"
          className="flex h-11 w-11 items-center justify-center rounded-full text-gray-500 active:bg-gray-100"
        >
          <X size={22} />
        </button>
        <h2 className="text-base font-bold">친구</h2>
      </header>

      <div className="grid shrink-0 grid-cols-3 border-b border-gray-100" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`h-12 text-sm font-semibold ${
              tab === t.key ? "border-b-2 border-orange-500 text-gray-900" : "text-gray-400"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "search" && (
        <div className="shrink-0 px-5 pt-3">
          <label className="flex h-12 items-center gap-2 rounded-xl bg-gray-100 px-3">
            <Search size={18} className="text-gray-400" />
            <input
              autoFocus
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="닉네임으로 찾기"
              className="min-w-0 flex-1 bg-transparent text-base outline-none"
            />
          </label>
        </div>
      )}

      {error && <p className="px-5 pt-2 text-sm text-red-500">{error}</p>}

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        {tab === "search" && current === null ? (
          <p className="mt-8 text-center text-sm text-gray-400">함께 기록할 친구의 닉네임을 검색해 보세요.</p>
        ) : current === undefined || current === null || followingIds === null ? (
          <p className="mt-8 text-center text-sm text-gray-400">불러오는 중…</p>
        ) : current.length === 0 ? (
          <p className="mt-8 text-center text-sm text-gray-400">
            {tab === "followers" ? "아직 나를 팔로우한 사람이 없어요." : tab === "following" ? "아직 팔로우한 사람이 없어요." : "검색 결과가 없어요."}
          </p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {current.map((u) => (
              <li key={u.id}>
                <UserListItem
                  user={u}
                  isMe={u.id === myId}
                  following={followingIds.has(u.id)}
                  followBusy={busy.has(u.id)}
                  onToggleFollow={() => toggle(u)}
                  onOpenProfile={onClose}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
