"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Ban, ChevronRight, ShieldAlert, Star, Trash2, Undo2, UserX } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loginHref } from "@/lib/loginNext";
import { fetchMyAccount, isMissingRpc } from "@/lib/myAccount";
import { categoryLabel } from "@/lib/categories";
import { deleteMatplyReportTarget, fetchMatplyReportTargets, REPORT_TARGET_LABEL, type MatplyReportTarget } from "@/lib/matplyReports";
import {
  NO_SANCTIONS,
  SANCTION_COLUMNS,
  SANCTION_DURATIONS,
  SANCTION_LABEL,
  SANCTION_REASON_MAX,
  activeSanctions,
  sanctionEndLabel,
  type SanctionRow,
  type SanctionType,
  type UserSanctions,
} from "@/lib/sanctions";

const SANCTION_TYPES: SanctionType[] = ["review", "nickname"];

/** 리뷰 작성자들의 지금 유효한 이용 제한. 칸이 없는 DB(user_sanctions.sql 미실행)면 빈 Map */
async function fetchAuthorSanctions(userIds: string[]): Promise<Map<string, UserSanctions>> {
  const map = new Map<string, UserSanctions>();
  if (!userIds.length) return map;
  const supabase = createClient();
  let { data, error }: { data: unknown; error: { code?: string } | null } = await supabase.rpc("get_user_sanctions", {
    p_user_ids: userIds,
  });
  // users_privacy.sql 실행 전이면 예전처럼 users 에서 직접 읽는다
  if (isMissingRpc(error)) {
    ({ data, error } = await supabase.from("users").select(`id, ${SANCTION_COLUMNS}`).in("id", userIds));
  }
  if (error) {
    if (error.code !== "42703") console.error("[admin/reports] 이용 제한 조회 실패", error);
    return map;
  }
  for (const row of (data ?? []) as (SanctionRow & { id: string })[]) map.set(row.id, activeSanctions(row));
  return map;
}

type ReportStatus = "pending" | "resolved" | "dismissed";
type Filter = "all" | ReportStatus;

type Report = {
  id: string;
  target_type: keyof typeof REPORT_TARGET_LABEL;
  target_id: string;
  reason: string;
  detail: string | null;
  created_at: string;
  status: ReportStatus;
  reviewed_at: string | null;
  resolution_note: string | null;
  reporter: { nickname: string } | null;
};

type ReviewTarget = {
  id: string;
  user_id: string;
  place_id: string;
  rating: number;
  comment: string | null;
  photo_url: string | null;
  created_at: string;
  user: { nickname: string } | null;
  place: { id: string; name: string } | null;
};

type PlaceTarget = {
  id: string;
  name: string;
  category: string;
  road_address: string | null;
  address: string | null;
};

/** 닉네임 초기화 이력 중 아직 되돌리지 않은 것 (supabase/nickname_reset_logs.sql) */
type ResetLog = {
  id: string;
  target_user_id: string;
  previous_nickname: string;
  reset_nickname: string;
  reset_at: string;
  /** 초기화 때 함께 처리한 신고 (되돌리면 이 신고도 '미처리'로) */
  report_id: string | null;
};
const RESET_LOG_COLUMNS = "id, target_user_id, previous_nickname, reset_nickname, reset_at, report_id";

/** 유저별 가장 최근의 되돌리지 않은 초기화 기록. 테이블이 없는 DB 면 빈 Map */
async function fetchActiveResetLogs(userIds: string[]): Promise<Map<string, ResetLog>> {
  const map = new Map<string, ResetLog>();
  if (!userIds.length) return map;
  const { data, error } = await createClient()
    .from("nickname_reset_logs")
    .select(RESET_LOG_COLUMNS)
    .in("target_user_id", userIds)
    .is("reverted_at", null)
    .order("reset_at", { ascending: false });
  if (error) {
    if (error.code !== "42P01" && error.code !== "PGRST205") console.error("[admin/reports] 초기화 이력 조회 실패", error);
    return map;
  }
  for (const log of (data ?? []) as ResetLog[]) if (!map.has(log.target_user_id)) map.set(log.target_user_id, log);
  return map;
}

const REPORT_COLUMNS =
  "id, target_type, target_id, reason, detail, created_at, status, reviewed_at, resolution_note, reporter:users!reports_reporter_id_fkey(nickname)";
const NOTE_MAX = 500;
/** 한 번에 불러오는 신고 수 (최근 순) */
const LIST_LIMIT = 300;

const STATUS_LABEL: Record<ReportStatus, string> = {
  pending: "미처리",
  resolved: "처리 완료",
  dismissed: "반려",
};
const STATUS_STYLE: Record<ReportStatus, string> = {
  pending: "bg-orange-50 text-orange-600",
  resolved: "bg-emerald-50 text-emerald-700",
  dismissed: "bg-gray-100 text-gray-500",
};
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "pending", label: "미처리" },
  { key: "resolved", label: "처리 완료" },
  { key: "dismissed", label: "반려" },
];

function formatDateTime(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * 운영자(슈퍼바이저) 전용 신고 확인·처리 화면.
 * users.role = 'supervisor' 만 볼 수 있다 (DB 도 RLS 로 막음 — supabase/supervisor_reports.sql).
 * 진입: 설정 > 운영 > 신고 관리
 */
export default function AdminReportsPage() {
  const router = useRouter();
  /** checking = 권한 확인 중 / denied = 권한 없음 / login = 비로그인 / setup = SQL 미실행 / ok */
  const [access, setAccess] = useState<"checking" | "denied" | "login" | "setup" | "ok">("checking");
  const [reports, setReports] = useState<Report[] | null>(null);
  const [reviews, setReviews] = useState<Map<string, ReviewTarget>>(new Map());
  const [places, setPlaces] = useState<Map<string, PlaceTarget>>(new Map());
  const [matplies, setMatplies] = useState<Map<string, MatplyReportTarget>>(new Map());
  /** 리뷰 작성자별 되돌릴 수 있는 닉네임 초기화 기록 */
  const [resetLogs, setResetLogs] = useState<Map<string, ResetLog>>(new Map());
  /** 리뷰 작성자별 지금 걸려 있는 이용 제한 */
  const [sanctions, setSanctions] = useState<Map<string, UserSanctions>>(new Map());
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState<Filter>("pending");

  const load = useCallback(async () => {
    const supabase = createClient();
    setLoadError(false);
    const { data, error } = await supabase
      .from("reports")
      .select(REPORT_COLUMNS)
      .order("created_at", { ascending: false })
      .limit(LIST_LIMIT);
    if (error) {
      console.error("[admin/reports] 신고 조회 실패", error);
      setLoadError(true);
      setReports([]);
      return;
    }
    const list = (data ?? []) as unknown as Report[];

    const reviewIds = [...new Set(list.filter((r) => r.target_type === "review").map((r) => r.target_id))];
    const placeIds = [...new Set(list.filter((r) => r.target_type === "place").map((r) => r.target_id))];
    const [reviewRes, placeRes, matplyTargets] = await Promise.all([
      reviewIds.length
        ? supabase
            .from("reviews")
            .select(
              "id, user_id, place_id, rating, comment, photo_url, created_at, user:users!reviews_user_id_fkey(nickname), place:places(id, name)",
            )
            .in("id", reviewIds)
        : Promise.resolve({ data: [], error: null }),
      placeIds.length
        ? supabase.from("places").select("id, name, category, road_address, address").in("id", placeIds)
        : Promise.resolve({ data: [], error: null }),
      fetchMatplyReportTargets(supabase, list),
    ]);
    if (reviewRes.error) console.error("[admin/reports] 신고 리뷰 조회 실패", reviewRes.error);
    if (placeRes.error) console.error("[admin/reports] 신고 매장 조회 실패", placeRes.error);
    const reviewList = (reviewRes.data ?? []) as unknown as ReviewTarget[];
    const authorIds = [...new Set(reviewList.map((r) => r.user_id))];
    const [logs, authorSanctions] = await Promise.all([fetchActiveResetLogs(authorIds), fetchAuthorSanctions(authorIds)]);
    setReviews(new Map(reviewList.map((r) => [r.id, r])));
    setPlaces(new Map(((placeRes.data ?? []) as unknown as PlaceTarget[]).map((p) => [p.id, p])));
    setMatplies(matplyTargets);
    setResetLogs(logs);
    setSanctions(authorSanctions);
    setReports(list);
  }, []);

  // 권한 확인 → 슈퍼바이저면 목록 불러오기
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!session) return setAccess("login");
      const { data, error } = await fetchMyAccount(supabase, session.user.id);
      if (cancelled) return;
      if (error) {
        // role 칸이 아직 없으면 (supervisor_reports.sql 미실행) 42703
        console.error("[admin/reports] 권한 확인 실패", error);
        return setAccess(error.code === "42703" ? "setup" : "denied");
      }
      if (data?.role !== "supervisor") return setAccess("denied");
      setAccess("ok");
      await load();
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, pending: 0, resolved: 0, dismissed: 0 };
    for (const r of reports ?? []) {
      c.all += 1;
      c[r.status] += 1;
    }
    return c;
  }, [reports]);
  const visible = (reports ?? []).filter((r) => filter === "all" || r.status === filter);

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/settings");
  }

  /** 처리 결과를 목록에 바로 반영 */
  function applyUpdate(updated: Report) {
    setReports((prev) => prev?.map((r) => (r.id === updated.id ? updated : r)) ?? prev);
  }

  /** 닉네임 초기화·되돌리기 후 그 유저가 쓴 리뷰들의 작성자 이름을 바로 바꾸고, 되돌리기 기록을 다시 읽는다 */
  async function renameUser(userId: string, nickname: string) {
    setReviews((prev) => {
      const next = new Map(prev);
      for (const [id, r] of next) if (r.user_id === userId) next.set(id, { ...r, user: { nickname } });
      return next;
    });
    const logs = await fetchActiveResetLogs([userId]);
    setResetLogs((prev) => {
      const next = new Map(prev);
      const log = logs.get(userId);
      if (log) next.set(userId, log);
      else next.delete(userId);
      return next;
    });
  }

  /** 이용 제한 적용·해제 후 그 유저의 제한 상태를 다시 읽는다 (같은 작성자의 다른 신고 카드에도 반영) */
  async function refreshSanctions(userId: string) {
    const fresh = await fetchAuthorSanctions([userId]);
    setSanctions((prev) => new Map(prev).set(userId, fresh.get(userId) ?? NO_SANCTIONS));
  }

  /** 리뷰 삭제 후 목록에서 '삭제된 리뷰' 로 보이게 */
  function forgetReview(reviewId: string) {
    setReviews((prev) => {
      const next = new Map(prev);
      next.delete(reviewId);
      return next;
    });
  }

  return (
    <div className="min-h-full bg-gray-50 pb-10">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-gray-100 bg-white/90 px-2 backdrop-blur-md">
        <button
          type="button"
          onClick={goBack}
          aria-label="뒤로가기"
          className="flex h-11 w-11 items-center justify-center rounded-full text-gray-700 active:bg-gray-100"
        >
          <ArrowLeft size={22} />
        </button>
        <h1 className="text-base font-bold">신고 관리</h1>
      </header>

      {access === "checking" && (
        <div className="space-y-3 px-4 pt-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
      )}

      {(access === "denied" || access === "login" || access === "setup") && (
        <div className="flex flex-col items-center px-8 pt-24 text-center">
          <ShieldAlert size={40} className="text-gray-300" />
          <p className="mt-4 text-base font-bold text-gray-900">
            {access === "login" ? "로그인이 필요해요" : access === "setup" ? "아직 준비 중이에요" : "접근 권한이 없어요"}
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-gray-500">
            {access === "login"
              ? "운영자 계정으로 로그인해 주세요."
              : access === "setup"
                ? "DB 설정(supervisor_reports.sql)을 먼저 실행해 주세요."
                : "이 화면은 운영자만 볼 수 있어요."}
          </p>
          <Link
            href={access === "login" ? loginHref("/admin/reports") : "/mypage"}
            replace
            className="mt-6 flex h-12 w-full max-w-[260px] items-center justify-center rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600"
          >
            {access === "login" ? "로그인하기" : "마이페이지로 돌아가기"}
          </Link>
        </div>
      )}

      {access === "ok" && (
        <>
          {/* 상태 필터 */}
          <div className="sticky top-14 z-20 flex gap-2 overflow-x-auto border-b border-gray-100 bg-white px-4 py-2.5 [scrollbar-width:none]">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                aria-pressed={filter === f.key}
                className={`h-9 shrink-0 rounded-full border px-3.5 text-sm ${
                  filter === f.key
                    ? "border-gray-900 bg-gray-900 font-semibold text-white"
                    : "border-gray-200 bg-white text-gray-700"
                }`}
              >
                {f.label} <span className={filter === f.key ? "text-white/70" : "text-gray-400"}>{counts[f.key]}</span>
              </button>
            ))}
          </div>

          {loadError && (
            <div className="mx-4 mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">
              신고 목록을 불러오지 못했어요.{" "}
              <button type="button" onClick={load} className="font-semibold underline">
                다시 시도
              </button>
            </div>
          )}

          {reports === null ? (
            <div className="space-y-3 px-4 pt-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-28 animate-pulse rounded-2xl bg-white" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            !loadError && <p className="px-5 pt-16 text-center text-sm text-gray-400">해당하는 신고가 없어요.</p>
          ) : (
            <ul className="space-y-3 px-4 pt-4">
              {visible.map((r) => (
                <ReportCard
                  key={r.id}
                  report={r}
                  review={r.target_type === "review" ? reviews.get(r.target_id) : undefined}
                  place={r.target_type === "place" ? places.get(r.target_id) : undefined}
                  matply={matplies.get(r.target_id)}
                  onMatplyDeleted={() => load()}
                  resetLog={r.target_type === "review" ? resetLogs.get(reviews.get(r.target_id)?.user_id ?? "") : undefined}
                  sanctions={r.target_type === "review" ? sanctions.get(reviews.get(r.target_id)?.user_id ?? "") : undefined}
                  onUpdated={applyUpdate}
                  onReviewDeleted={forgetReview}
                  onNicknameReset={renameUser}
                  onSanctionsChanged={refreshSanctions}
                />
              ))}
            </ul>
          )}
          {reports && reports.length >= LIST_LIMIT && (
            <p className="px-5 pt-4 text-center text-xs text-gray-400">최근 {LIST_LIMIT}건까지 보여요.</p>
          )}
        </>
      )}
    </div>
  );
}

function ReportCard({
  report,
  review,
  place,
  matply,
  onMatplyDeleted,
  resetLog,
  sanctions,
  onUpdated,
  onReviewDeleted,
  onNicknameReset,
  onSanctionsChanged,
}: {
  report: Report;
  review: ReviewTarget | undefined;
  place: PlaceTarget | undefined;
  matply: MatplyReportTarget | undefined;
  onMatplyDeleted: () => void;
  /** 리뷰 작성자의 되돌릴 수 있는 닉네임 초기화 기록 */
  resetLog: ResetLog | undefined;
  /** 리뷰 작성자에게 지금 걸려 있는 이용 제한 */
  sanctions: UserSanctions | undefined;
  onUpdated: (r: Report) => void;
  onReviewDeleted: (reviewId: string) => void;
  onNicknameReset: (userId: string, nickname: string) => Promise<void>;
  onSanctionsChanged: (userId: string) => Promise<void>;
}) {
  const [note, setNote] = useState(report.resolution_note ?? "");
  // 다른 카드의 되돌리기 등으로 이 신고의 메모가 바깥에서 바뀌면 입력 칸도 맞춘다
  const [seenNote, setSeenNote] = useState(report.resolution_note);
  if (seenNote !== report.resolution_note) {
    setSeenNote(report.resolution_note);
    setNote(report.resolution_note ?? "");
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmMatplyDelete, setConfirmMatplyDelete] = useState(false);
  /** 닉네임 초기화 확인 창 (null = 닫힘) */
  const [resetForm, setResetForm] = useState<{ note: string; resolve: boolean } | null>(null);
  const [resetDone, setResetDone] = useState<string | null>(null);
  const [confirmRevert, setConfirmRevert] = useState(false);
  /** 이용 제한 창 (null = 닫힘). days: 0 = 제재 없음, null = 영구 */
  const [sanctionForm, setSanctionForm] = useState<{
    types: SanctionType[];
    days: number | null;
    reason: string;
    resolve: boolean;
  } | null>(null);
  /** 해제 확인 중인 제한 종류 */
  const [confirmLift, setConfirmLift] = useState<SanctionType | null>(null);
  const [sanctionDone, setSanctionDone] = useState<string | null>(null);

  function openSanction() {
    setError(null);
    setSanctionDone(null);
    setSanctionForm({ types: ["review"], days: 7, reason: report.reason, resolve: report.status === "pending" });
  }

  function sanctionErrorMessage(error: { code?: string; message?: string } | null, fallback: string) {
    return error?.code === "42501"
      ? "운영자만 이용 제한을 바꿀 수 있어요."
      : error?.code === "PGRST202"
        ? "DB 설정(user_sanctions.sql)을 먼저 실행해 주세요."
        : error?.code === "22023" || error?.code === "P0002"
          ? (error.message ?? fallback)
          : fallback;
  }

  /** 이용 제한 적용 (운영자 전용 RPC). '제재 없음' 이면 신고 처리만 */
  async function applySanction() {
    if (!review || !sanctionForm) return;
    const { types, days, reason, resolve } = sanctionForm;
    const resolveReport = resolve && report.status === "pending";
    if (days === 0) {
      if (resolveReport) await setStatus("resolved");
      setSanctionForm(null);
      return;
    }
    if (!types.length) return setError("제한 종류를 골라 주세요.");
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { error } = await supabase.rpc("apply_user_sanction", {
      p_user_id: review.user_id,
      p_types: types,
      p_days: days,
      p_reason: reason.trim() || null,
      p_report_id: resolveReport ? report.id : null,
      p_note: resolveReport ? note.trim() || null : null,
    });
    if (error) {
      console.error("[admin/reports] 이용 제한 실패", error);
      setBusy(false);
      setSanctionForm(null);
      setError(sanctionErrorMessage(error, "이용 제한을 적용하지 못했어요. 다시 시도해 주세요."));
      return;
    }
    if (resolveReport) {
      const { data: fresh } = await supabase.from("reports").select(REPORT_COLUMNS).eq("id", report.id).maybeSingle();
      if (fresh) {
        const updated = fresh as unknown as Report;
        setNote(updated.resolution_note ?? "");
        onUpdated(updated);
      }
    }
    await onSanctionsChanged(review.user_id);
    setSanctionDone(
      `${types.map((t) => SANCTION_LABEL[t]).join(" · ")}을(를) ${days === null ? "영구 적용" : `${days}일 적용`}했어요.`,
    );
    setBusy(false);
    setSanctionForm(null);
  }

  /** 이용 제한 해제 (운영자 전용 RPC) */
  async function liftSanction(type: SanctionType) {
    if (!review) return;
    setBusy(true);
    setError(null);
    const { error } = await createClient().rpc("lift_user_sanction", { p_user_id: review.user_id, p_types: [type] });
    setConfirmLift(null);
    if (error) {
      console.error("[admin/reports] 이용 제한 해제 실패", error);
      setBusy(false);
      setError(sanctionErrorMessage(error, "제한을 해제하지 못했어요. 다시 시도해 주세요."));
      return;
    }
    await onSanctionsChanged(review.user_id);
    setSanctionDone(`${SANCTION_LABEL[type]}을(를) 해제했어요.`);
    setBusy(false);
  }

  /** 되돌리기: 원래 닉네임 복구 + 재사용 차단 해제 (운영자 전용 RPC) */
  async function revertReset() {
    if (!review || !resetLog) return;
    setBusy(true);
    setError(null);
    const { data, error } = await createClient().rpc("revert_nickname_reset", { p_log_id: resetLog.id });
    setBusy(false);
    setConfirmRevert(false);
    if (error || typeof data !== "string") {
      console.error("[admin/reports] 닉네임 되돌리기 실패", error);
      setError(
        error?.code === "SM002"
          ? `다른 회원이 이미 '${resetLog.previous_nickname}' 닉네임을 쓰고 있어 되돌릴 수 없어요.`
          : error?.code === "42501"
            ? "운영자만 되돌릴 수 있어요."
            : error?.code === "PGRST202"
              ? "DB 설정(nickname_reset_logs.sql)을 먼저 실행해 주세요."
              : (error?.message ?? "되돌리지 못했어요. 다시 시도해 주세요."),
      );
      return;
    }
    setResetDone(null);
    // 연결된 신고(이 카드가 아닐 수도 있음)는 DB 에서 '미처리'로 바뀌었으니 다시 읽어 목록·필터에 반영
    if (resetLog.report_id) {
      const { data: fresh } = await createClient()
        .from("reports")
        .select(REPORT_COLUMNS)
        .eq("id", resetLog.report_id)
        .maybeSingle();
      if (fresh) onUpdated(fresh as unknown as Report);
    }
    await onNicknameReset(review.user_id, data);
  }

  function openReset() {
    setError(null);
    setResetDone(null);
    setResetForm({ note: note.trim() || "부적절한 닉네임을 초기화했어요.", resolve: true });
  }

  /** 운영자 전용 RPC — 새 닉네임으로 바꾸고, 선택하면 이 신고도 처리 완료 + 메모 */
  async function resetNickname() {
    if (!review || !resetForm) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { data, error } = await supabase.rpc("reset_user_nickname", {
      p_user_id: review.user_id,
      p_report_id: resetForm.resolve ? report.id : null,
      p_note: resetForm.resolve ? resetForm.note.trim() || null : null,
    });
    if (error || typeof data !== "string") {
      console.error("[admin/reports] 닉네임 초기화 실패", error);
      setBusy(false);
      setResetForm(null);
      setError(
        error?.code === "42501"
          ? "운영자만 닉네임을 초기화할 수 있어요."
          : error?.code === "PGRST202"
            ? "DB 설정(supervisor_nickname_reset.sql)을 먼저 실행해 주세요."
            : "닉네임을 초기화하지 못했어요. 다시 시도해 주세요.",
      );
      return;
    }
    await onNicknameReset(review.user_id, data);
    setResetDone(data);
    if (resetForm.resolve) {
      // 신고 상태·메모·처리 시각을 DB 값으로 다시 읽어 바로 반영
      const { data: fresh } = await supabase.from("reports").select(REPORT_COLUMNS).eq("id", report.id).maybeSingle();
      if (fresh) {
        const updated = fresh as unknown as Report;
        setNote(updated.resolution_note ?? "");
        onUpdated(updated);
      }
    }
    setBusy(false);
    setResetForm(null);
  }

  async function setStatus(status: ReportStatus, noteOverride?: string) {
    setBusy(true);
    setError(null);
    const trimmed = (noteOverride ?? note).trim();
    const { data, error } = await createClient()
      .from("reports")
      .update({ status, resolution_note: status === "pending" ? null : trimmed || null })
      .eq("id", report.id)
      .select(REPORT_COLUMNS)
      .maybeSingle();
    setBusy(false);
    if (error || !data) {
      console.error("[admin/reports] 처리 실패", error);
      setError("저장하지 못했어요. 다시 시도해 주세요.");
      return false;
    }
    const updated = data as unknown as Report;
    setNote(updated.resolution_note ?? "");
    onUpdated(updated);
    return true;
  }

  async function deleteReview() {
    if (!review) return;
    setBusy(true);
    setError(null);
    const { data, error } = await createClient().from("reviews").delete().eq("id", review.id).select("id");
    if (error || !data?.length) {
      // 권한이 없으면 에러 없이 0건 삭제로 끝난다
      console.error("[admin/reports] 리뷰 삭제 실패", error);
      setBusy(false);
      setConfirmDelete(false);
      setError("리뷰를 삭제하지 못했어요. 권한을 확인해 주세요.");
      return;
    }
    setConfirmDelete(false);
    onReviewDeleted(review.id);
    // 리뷰를 지웠으면 이 신고는 '처리 완료' 로 (메모가 비어 있으면 자동 메모)
    await setStatus("resolved", note.trim() || "신고된 리뷰 삭제");
  }

  /** 신고된 맛플리 · 댓글 삭제 (운영자 권한은 DB 가 확인) */
  async function deleteMatplyTarget() {
    if (!matply) return;
    setBusy(true);
    setError(null);
    const failed = await deleteMatplyReportTarget(createClient(), matply);
    if (failed) {
      setBusy(false);
      setConfirmMatplyDelete(false);
      return setError("삭제하지 못했어요. 권한을 확인해 주세요.");
    }
    await setStatus("resolved", note.trim() || `신고된 ${REPORT_TARGET_LABEL[report.target_type]} 삭제`);
    onMatplyDeleted();
  }

  const pending = report.status === "pending";

  return (
    <li className="rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
      {/* 상단: 상태 · 대상 종류 · 접수 시각 */}
      <div className="flex items-center gap-1.5 text-xs">
        <span className={`rounded-full px-2 py-0.5 font-semibold ${STATUS_STYLE[report.status]}`}>
          {STATUS_LABEL[report.status]}
        </span>
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-gray-600">
          {REPORT_TARGET_LABEL[report.target_type]} 신고
        </span>
        <span className="ml-auto text-gray-400">{formatDateTime(report.created_at)}</span>
      </div>

      {/* 사유 · 상세 */}
      <p className="mt-2.5 text-[15px] font-bold text-gray-900">{report.reason}</p>
      {report.detail && <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-gray-600">{report.detail}</p>}
      <p className="mt-1 text-xs text-gray-400">신고자 {report.reporter?.nickname ?? "탈퇴한 회원"}</p>

      {/* 신고 대상 */}
      <div className="mt-3 rounded-xl bg-gray-50 px-3.5 py-3">
        {report.target_type === "review" ? (
          review ? (
            <>
              <div className="flex items-center gap-1.5 text-xs text-gray-500">
                <span className="font-semibold text-gray-800">{review.user?.nickname ?? "탈퇴한 회원"}</span>
                <span className="flex items-center gap-0.5 text-orange-500">
                  <Star size={12} className="fill-orange-500" />
                  {Number(review.rating).toFixed(1)}
                </span>
                <span className="text-gray-400">· {formatDateTime(review.created_at)}</span>
              </div>
              <div className="mt-1.5 flex gap-2.5">
                <p className="min-w-0 flex-1 whitespace-pre-line text-sm leading-relaxed text-gray-800">
                  {review.comment?.trim() || <span className="text-gray-400">(코멘트 없음)</span>}
                </p>
                {review.photo_url && (
                  <a href={review.photo_url} target="_blank" rel="noopener noreferrer" className="shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={review.photo_url} alt="리뷰 사진" className="h-16 w-16 rounded-lg bg-gray-200 object-cover" />
                  </a>
                )}
              </div>
              {review.place && (
                <Link
                  href={`/places/${review.place.id}`}
                  className="mt-2 flex h-9 items-center gap-0.5 text-sm font-semibold text-gray-700 active:opacity-70"
                >
                  <span className="truncate">{review.place.name}</span>
                  <ChevronRight size={16} className="shrink-0 text-gray-400" />
                </Link>
              )}
            </>
          ) : (
            <p className="text-sm text-gray-400">삭제된 리뷰예요.</p>
          )
        ) : report.target_type !== "place" ? (
          matply ? (
            <Link href={`/matply/${matply.matply_id}`} className="block active:opacity-70">
              <p className="truncate text-sm font-semibold text-gray-900">{matply.title}</p>
              <p className="mt-0.5 text-xs text-gray-500">{matply.nickname ?? "탈퇴한 회원"}</p>
              {matply.body && <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-gray-700">{matply.body}</p>}
            </Link>
          ) : (
            <p className="text-sm text-gray-400">삭제됐거나 볼 수 없는 {REPORT_TARGET_LABEL[report.target_type]}예요.</p>
          )
        ) : place ? (
          <Link href={`/places/${place.id}`} className="flex items-center gap-2 active:opacity-70">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-gray-900">{place.name}</p>
              <p className="mt-0.5 truncate text-xs text-gray-500">
                {categoryLabel(place.category)} · {place.road_address ?? place.address ?? "주소 정보 없음"}
              </p>
            </div>
            <ChevronRight size={18} className="shrink-0 text-gray-400" />
          </Link>
        ) : (
          <p className="text-sm text-gray-400">삭제된 가게예요.</p>
        )}
      </div>

      {matply && pending && (
        <button
          type="button"
          disabled={busy}
          onClick={() => (confirmMatplyDelete ? deleteMatplyTarget() : setConfirmMatplyDelete(true))}
          className="mt-3 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-red-200 text-sm font-semibold text-red-600 active:bg-red-50 disabled:opacity-50"
        >
          <Trash2 size={15} />
          {confirmMatplyDelete ? "한 번 더 누르면 삭제돼요" : `${REPORT_TARGET_LABEL[report.target_type]} 삭제`}
        </button>
      )}

      {/* 처리 */}
      {report.reviewed_at && !pending && (
        <p className="mt-3 text-xs text-gray-500">
          {formatDateTime(report.reviewed_at)} {STATUS_LABEL[report.status]}
          {report.resolution_note ? ` · ${report.resolution_note}` : ""}
        </p>
      )}

      {pending ? (
        <>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={NOTE_MAX}
            rows={2}
            placeholder="처리 메모 (선택 · 신고한 회원에게도 보여요)"
            className="mt-3 w-full resize-none rounded-xl border border-gray-200 px-3.5 py-2.5 text-base leading-snug outline-none focus:border-orange-500"
          />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => setStatus("dismissed")}
              disabled={busy}
              className="h-11 flex-1 rounded-xl border border-gray-300 text-sm font-medium text-gray-700 active:bg-gray-50 disabled:opacity-50"
            >
              반려
            </button>
            <button
              type="button"
              onClick={() => setStatus("resolved")}
              disabled={busy}
              className="h-11 flex-1 rounded-xl bg-gray-900 text-sm font-semibold text-white active:bg-black disabled:opacity-50"
            >
              처리 완료
            </button>
          </div>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setStatus("pending")}
          disabled={busy}
          className="mt-2 h-9 rounded-lg px-1 text-xs font-medium text-gray-500 underline active:bg-gray-50 disabled:opacity-50"
        >
          미처리로 되돌리기
        </button>
      )}

      {review && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={openReset}
            disabled={busy}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-gray-200 text-sm font-medium text-gray-700 active:bg-gray-50 disabled:opacity-50"
          >
            <UserX size={16} /> 닉네임 초기화
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            disabled={busy}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-medium text-red-500 active:bg-red-50 disabled:opacity-50"
          >
            <Trash2 size={16} /> 리뷰 삭제
          </button>
        </div>
      )}

      {review && (
        <button
          type="button"
          onClick={openSanction}
          disabled={busy}
          className="mt-2 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-red-200 text-sm font-medium text-red-600 active:bg-red-50 disabled:opacity-50"
        >
          <Ban size={16} /> 이용 제한 (리뷰 작성 · 닉네임 변경)
        </button>
      )}

      {/* 작성자에게 지금 걸려 있는 제한: 만료 일시 또는 영구 + 해제 */}
      {review &&
        sanctions &&
        SANCTION_TYPES.filter((t) => sanctions[t]).map((t) => (
          <div key={t} className="mt-2 flex items-center gap-2 rounded-xl bg-red-50 px-3.5 py-2.5">
            <div className="min-w-0 flex-1 text-xs leading-relaxed">
              <p className="font-semibold text-red-700">{SANCTION_LABEL[t]} 중</p>
              <p className="text-red-600/80">{sanctionEndLabel(sanctions[t]!)}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setConfirmLift(t);
              }}
              disabled={busy}
              className="flex h-9 shrink-0 items-center rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 active:bg-red-100 disabled:opacity-50"
            >
              해제
            </button>
          </div>
        ))}

      {sanctionDone && <p className="mt-2 text-sm text-emerald-700">{sanctionDone}</p>}

      {resetDone && <p className="mt-2 text-sm text-emerald-700">닉네임을 &lsquo;{resetDone}&rsquo;(으)로 바꿨어요.</p>}

      {/* 되돌릴 수 있는 초기화 기록: 원래 닉네임은 되돌리기 전까지 누구도 다시 쓸 수 없음 */}
      {review && resetLog && (
        <div className="mt-2 flex items-center gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5">
          <div className="min-w-0 flex-1 text-xs leading-relaxed text-amber-900">
            <p className="truncate">
              <span className="font-semibold">{resetLog.previous_nickname}</span> → {resetLog.reset_nickname}
            </p>
            <p className="text-amber-700/80">{formatDateTime(resetLog.reset_at)} 초기화 · 원래 닉네임 사용 금지 중</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setConfirmRevert(true);
            }}
            disabled={busy}
            className="flex h-9 shrink-0 items-center gap-1 rounded-lg border border-amber-200 bg-white px-3 text-xs font-semibold text-amber-900 active:bg-amber-100 disabled:opacity-50"
          >
            <Undo2 size={14} /> 되돌리기
          </button>
        </div>
      )}

      {/* 되돌리기 확인 */}
      {confirmRevert && review && resetLog && (
        <div
          className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-center justify-center bg-black/40 px-6"
          role="dialog"
          aria-modal
          aria-label="닉네임 되돌리기"
        >
          <div className="w-full max-w-[360px] rounded-2xl bg-white p-6">
            <h2 className="text-lg font-bold">원래 닉네임으로 되돌릴까요?</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-500">
              <span className="font-semibold text-gray-900">{resetLog.reset_nickname}</span> →{" "}
              <span className="font-semibold text-gray-900">{resetLog.previous_nickname}</span>
              <br />
              원래 닉네임 사용 금지도 함께 풀려요.
              {resetLog.report_id && " 초기화 때 처리한 신고는 다시 '미처리'로 돌아가요."}
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmRevert(false)}
                disabled={busy}
                className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={revertReset}
                disabled={busy}
                className="h-12 flex-1 rounded-xl bg-gray-900 text-sm font-semibold text-white active:bg-black disabled:opacity-60"
              >
                {busy ? "되돌리는 중…" : "되돌리기"}
              </button>
            </div>
          </div>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-500">{error}</p>}

      {/* 닉네임 초기화 확인 */}
      {resetForm && review && (
        <div
          className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-center justify-center bg-black/40 px-6"
          role="dialog"
          aria-modal
          aria-label="닉네임 초기화"
        >
          <div className="w-full max-w-[360px] rounded-2xl bg-white p-6">
            <h2 className="text-lg font-bold">닉네임을 초기화할까요?</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-500">
              현재 닉네임 <span className="font-semibold text-gray-900">{review.user?.nickname ?? "(없음)"}</span> 을(를) 무작위
              닉네임(미식가_xxxx)으로 바꿔요. 되돌릴 수 없어요.
            </p>
            <label className="mt-4 flex min-h-11 items-center gap-2 text-sm text-gray-800">
              <input
                type="checkbox"
                checked={resetForm.resolve}
                onChange={(e) => setResetForm({ ...resetForm, resolve: e.target.checked })}
                className="h-5 w-5 accent-orange-500"
              />
              이 신고를 &lsquo;처리 완료&rsquo;로 표시
            </label>
            {resetForm.resolve && (
              <textarea
                value={resetForm.note}
                onChange={(e) => setResetForm({ ...resetForm, note: e.target.value })}
                maxLength={NOTE_MAX}
                rows={2}
                placeholder="처리 메모 (선택 · 신고한 회원에게도 보여요)"
                className="mt-1 w-full resize-none rounded-xl border border-gray-200 px-3.5 py-2.5 text-base leading-snug outline-none focus:border-orange-500"
              />
            )}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setResetForm(null)}
                disabled={busy}
                className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={resetNickname}
                disabled={busy}
                className="h-12 flex-1 rounded-xl bg-gray-900 text-sm font-semibold text-white active:bg-black disabled:opacity-60"
              >
                {busy ? "바꾸는 중…" : "초기화하기"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 이용 제한 적용 */}
      {sanctionForm && review && (
        <div
          className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-center justify-center bg-black/40 px-6"
          role="dialog"
          aria-modal
          aria-label="이용 제한"
        >
          <div className="max-h-[90dvh] w-full max-w-[360px] overflow-y-auto rounded-2xl bg-white p-6">
            <h2 className="text-lg font-bold">이용 제한</h2>
            <p className="mt-1 text-sm text-gray-500">
              대상 <span className="font-semibold text-gray-900">{review.user?.nickname ?? "탈퇴한 회원"}</span> · 적용하면
              알림함으로 안내가 가요
            </p>

            <p className="mt-4 text-sm font-semibold text-gray-700">기간</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {SANCTION_DURATIONS.map((d) => (
                <button
                  key={d.label}
                  type="button"
                  onClick={() => setSanctionForm({ ...sanctionForm, days: d.days })}
                  aria-pressed={sanctionForm.days === d.days}
                  className={`h-11 rounded-xl border text-sm ${
                    sanctionForm.days === d.days
                      ? d.days === 0
                        ? "border-gray-900 bg-gray-900 font-semibold text-white"
                        : "border-red-500 bg-red-500 font-semibold text-white"
                      : "border-gray-200 text-gray-700 active:bg-gray-50"
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>

            {sanctionForm.days !== 0 && (
              <>
                <p className="mt-4 text-sm font-semibold text-gray-700">제한 종류</p>
                {SANCTION_TYPES.map((t) => (
                  <label key={t} className="mt-1 flex min-h-11 items-center gap-2 text-sm text-gray-800">
                    <input
                      type="checkbox"
                      checked={sanctionForm.types.includes(t)}
                      onChange={(e) =>
                        setSanctionForm({
                          ...sanctionForm,
                          types: e.target.checked
                            ? [...sanctionForm.types, t]
                            : sanctionForm.types.filter((x) => x !== t),
                        })
                      }
                      className="h-5 w-5 accent-red-500"
                    />
                    {SANCTION_LABEL[t]}
                    {sanctions?.[t] && <span className="text-xs text-gray-400">(지금 제한 중 · 새 기간으로 바뀌어요)</span>}
                  </label>
                ))}
                <textarea
                  value={sanctionForm.reason}
                  onChange={(e) => setSanctionForm({ ...sanctionForm, reason: e.target.value })}
                  maxLength={SANCTION_REASON_MAX}
                  rows={2}
                  placeholder="제한 사유 (선택 · 제한된 회원에게 보여요)"
                  className="mt-2 w-full resize-none rounded-xl border border-gray-200 px-3.5 py-2.5 text-base leading-snug outline-none focus:border-orange-500"
                />
              </>
            )}

            {report.status === "pending" && (
              <label className="mt-2 flex min-h-11 items-center gap-2 text-sm text-gray-800">
                <input
                  type="checkbox"
                  checked={sanctionForm.resolve}
                  onChange={(e) => setSanctionForm({ ...sanctionForm, resolve: e.target.checked })}
                  className="h-5 w-5 accent-orange-500"
                />
                이 신고를 &lsquo;처리 완료&rsquo;로 표시 (처리 메모 함께 저장)
              </label>
            )}

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setSanctionForm(null)}
                disabled={busy}
                className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={applySanction}
                disabled={
                  busy ||
                  (sanctionForm.days !== 0 && !sanctionForm.types.length) ||
                  (sanctionForm.days === 0 && !(sanctionForm.resolve && report.status === "pending"))
                }
                className="h-12 flex-1 rounded-xl bg-red-500 text-sm font-semibold text-white active:bg-red-600 disabled:bg-gray-200 disabled:text-gray-400"
              >
                {busy ? "적용 중…" : sanctionForm.days === 0 ? "제한 없이 처리" : "제한 적용"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 이용 제한 해제 확인 */}
      {confirmLift && review && (
        <div
          className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-center justify-center bg-black/40 px-6"
          role="dialog"
          aria-modal
          aria-label="이용 제한 해제"
        >
          <div className="w-full max-w-[360px] rounded-2xl bg-white p-6">
            <h2 className="text-lg font-bold">{SANCTION_LABEL[confirmLift]}을(를) 해제할까요?</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-500">
              {review.user?.nickname ?? "탈퇴한 회원"} 님이 바로 다시{" "}
              {confirmLift === "review" ? "리뷰를 작성할" : "닉네임을 바꿀"} 수 있어요. 해제 안내 알림도 함께 가요.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmLift(null)}
                disabled={busy}
                className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => liftSanction(confirmLift)}
                disabled={busy}
                className="h-12 flex-1 rounded-xl bg-gray-900 text-sm font-semibold text-white active:bg-black disabled:opacity-60"
              >
                {busy ? "해제 중…" : "해제하기"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 리뷰 삭제 확인 */}
      {confirmDelete && review && (
        <div
          className="fixed inset-0 z-[70] mx-auto flex max-w-[430px] items-center justify-center bg-black/40 px-6"
          role="dialog"
          aria-modal
          aria-label="리뷰 삭제"
        >
          <div className="w-full max-w-[360px] rounded-2xl bg-white p-6">
            <h2 className="text-lg font-bold">이 리뷰를 삭제할까요?</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-500">
              {review.user?.nickname ?? "탈퇴한 회원"} 님의 리뷰가 바로 삭제되고 되돌릴 수 없어요. 이 신고는 &lsquo;처리 완료&rsquo;로
              바뀌어요.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                disabled={busy}
                className="h-12 flex-1 rounded-xl border border-gray-300 text-sm font-medium active:bg-gray-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={deleteReview}
                disabled={busy}
                className="h-12 flex-1 rounded-xl bg-red-500 text-sm font-semibold text-white active:bg-red-600 disabled:opacity-60"
              >
                {busy ? "삭제 중…" : "삭제하기"}
              </button>
            </div>
          </div>
        </div>
      )}
    </li>
  );
}
