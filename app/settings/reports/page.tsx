"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronRight, Siren, Star } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { loginHref } from "@/lib/loginNext";
import { fetchMatplyReportTargets, REPORT_TARGET_LABEL, type MatplyReportTarget } from "@/lib/matplyReports";
import ExpandableText from "@/components/ui/ExpandableText";

type ReportStatus = "pending" | "resolved" | "dismissed";

type MyReport = {
  id: string;
  target_type: keyof typeof REPORT_TARGET_LABEL;
  target_id: string;
  reason: string;
  detail: string | null;
  created_at: string;
  status: ReportStatus;
  reviewed_at: string | null;
  resolution_note: string | null;
};

type ReviewTarget = {
  id: string;
  rating: number;
  comment: string | null;
  user: { nickname: string } | null;
  place: { id: string; name: string } | null;
};

type PlaceTarget = { id: string; name: string };

const STATUS_LABEL: Record<ReportStatus, string> = {
  pending: "접수됨 (검토 중)",
  resolved: "처리 완료",
  dismissed: "반려",
};
const STATUS_STYLE: Record<ReportStatus, string> = {
  pending: "bg-orange-50 text-orange-600",
  resolved: "bg-emerald-50 text-emerald-700",
  dismissed: "bg-gray-100 text-gray-500",
};
/** 운영자 메모가 없을 때 보여줄 기본 안내 */
const DEFAULT_RESULT: Record<Exclude<ReportStatus, "pending">, string> = {
  resolved: "신고 내용을 확인하고 조치를 마쳤어요. 소중한 신고 감사해요.",
  dismissed: "검토 결과 운영 정책 위반에 해당하지 않아 반려됐어요.",
};

function formatDateTime(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * 설정 > 내 신고 내역: 내가 접수한 신고(reports.reporter_id = 나, 최신순)와 운영자 처리 결과.
 * RLS '본인 신고만 조회 가능' 으로 내 신고만 내려온다.
 */
export default function MyReportsPage() {
  const router = useRouter();
  /** undefined = 확인 중, null = 비로그인 */
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [reports, setReports] = useState<MyReport[] | null>(null);
  const [reviews, setReviews] = useState<Map<string, ReviewTarget>>(new Map());
  const [places, setPlaces] = useState<Map<string, PlaceTarget>>(new Map());
  const [matplies, setMatplies] = useState<Map<string, MatplyReportTarget>>(new Map());
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (cancelled) return;
      const id = session?.user.id ?? null;
      setUserId(id);
      if (!id) return;

      // 처리 상태 칸(supervisor_reports.sql)이 없는 DB 면 기본 칸만 다시 조회 → 모두 '검토 중'
      const fetchReports = (columns: string) =>
        supabase
          .from("reports")
          .select(columns)
          .eq("reporter_id", id)
          .order("created_at", { ascending: false })
          .overrideTypes<Partial<MyReport>[], { merge: false }>();
      const base = "id, target_type, target_id, reason, detail, created_at";
      let res = await fetchReports(`${base}, status, reviewed_at, resolution_note`);
      if (res.error?.code === "42703") res = await fetchReports(base);
      if (cancelled) return;
      if (res.error) {
        console.error("[settings/reports] 신고 내역 조회 실패", res.error);
        setLoadError(true);
        setReports([]);
        return;
      }
      const list = (res.data ?? []).map(
        (r) =>
          ({
            ...r,
            status: r.status ?? "pending",
            reviewed_at: r.reviewed_at ?? null,
            resolution_note: r.resolution_note ?? null,
          }) as MyReport,
      );

      const reviewIds = [...new Set(list.filter((r) => r.target_type === "review").map((r) => r.target_id))];
      const placeIds = [...new Set(list.filter((r) => r.target_type === "place").map((r) => r.target_id))];
      const [reviewRes, placeRes, matplyTargets] = await Promise.all([
        reviewIds.length
          ? supabase
              .from("reviews")
              .select("id, rating, comment, user:users!reviews_user_id_fkey(nickname), place:places(id, name)")
              .in("id", reviewIds)
          : Promise.resolve({ data: [], error: null }),
        placeIds.length
          ? supabase.from("places").select("id, name").in("id", placeIds)
          : Promise.resolve({ data: [], error: null }),
        fetchMatplyReportTargets(supabase, list),
      ]);
      if (cancelled) return;
      if (reviewRes.error) console.error("[settings/reports] 신고 리뷰 조회 실패", reviewRes.error);
      if (placeRes.error) console.error("[settings/reports] 신고 매장 조회 실패", placeRes.error);
      setReviews(new Map(((reviewRes.data ?? []) as unknown as ReviewTarget[]).map((r) => [r.id, r])));
      setPlaces(new Map(((placeRes.data ?? []) as unknown as PlaceTarget[]).map((p) => [p.id, p])));
      setMatplies(matplyTargets);
      setReports(list);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push("/settings");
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
        <h1 className="text-base font-bold">내 신고 내역</h1>
      </header>

      {userId === null ? (
        <div className="flex flex-col items-center px-8 pt-24 text-center">
          <Siren size={40} className="text-gray-300" />
          <p className="mt-4 text-base font-bold text-gray-900">로그인이 필요해요</p>
          <p className="mt-1.5 text-sm text-gray-500">로그인하면 내가 접수한 신고와 처리 결과를 볼 수 있어요.</p>
          <Link
            href={loginHref("/settings/reports")}
            className="mt-6 flex h-12 w-full max-w-[260px] items-center justify-center rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600"
          >
            로그인하기
          </Link>
        </div>
      ) : reports === null ? (
        <div className="space-y-3 px-4 pt-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
      ) : loadError ? (
        <p className="px-5 pt-16 text-center text-sm text-red-500">신고 내역을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</p>
      ) : reports.length === 0 ? (
        <div className="flex flex-col items-center px-8 pt-24 text-center">
          <Siren size={40} className="text-gray-300" />
          <p className="mt-4 text-sm text-gray-500">아직 접수한 신고 내역이 없어요.</p>
        </div>
      ) : (
        <>
          <p className="px-5 pt-4 text-xs text-gray-400">신고는 운영자가 확인한 뒤 처리 결과를 여기에 알려드려요.</p>
          <ul className="space-y-3 px-4 pt-3">
            {reports.map((r) => (
              <ReportCard
                key={r.id}
                report={r}
                review={r.target_type === "review" ? reviews.get(r.target_id) : undefined}
                place={r.target_type === "place" ? places.get(r.target_id) : undefined}
                matply={matplies.get(r.target_id)}
              />
            ))}
          </ul>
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
}: {
  report: MyReport;
  review: ReviewTarget | undefined;
  place: PlaceTarget | undefined;
  matply: MatplyReportTarget | undefined;
}) {
  const done = report.status !== "pending";
  return (
    <li className="rounded-2xl bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
      {/* 상태 · 접수 일시 */}
      <div className="flex items-center gap-1.5 text-xs">
        <span className={`rounded-full px-2 py-0.5 font-semibold ${STATUS_STYLE[report.status]}`}>
          {STATUS_LABEL[report.status]}
        </span>
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-gray-600">
          {REPORT_TARGET_LABEL[report.target_type]}
        </span>
        <span className="ml-auto text-gray-400">{formatDateTime(report.created_at)} 접수</span>
      </div>

      {/* 신고 대상 */}
      <div className="mt-3 rounded-xl bg-gray-50 px-3.5 py-3">
        {report.target_type === "review" ? (
          review ? (
            <>
              {review.place && <PlaceLink id={review.place.id} name={review.place.name} />}
              <div className="mt-1 flex items-center gap-1.5 text-xs text-gray-500">
                <span className="font-medium text-gray-700">{review.user?.nickname ?? "탈퇴한 회원"}</span>
                <span className="flex items-center gap-0.5 text-orange-500">
                  <Star size={12} className="fill-orange-500" />
                  {Number(review.rating).toFixed(1)}
                </span>
              </div>
              {review.comment?.trim() ? (
                <ExpandableText maxLines={2} wrapperClassName="mt-1" className="text-sm leading-relaxed text-gray-700">
                  {review.comment.trim()}
                </ExpandableText>
              ) : (
                <p className="mt-1 text-sm leading-relaxed text-gray-400">(코멘트 없음)</p>
              )}
            </>
          ) : (
            <p className="text-sm text-gray-400">삭제 처리된 리뷰예요.</p>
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
          <PlaceLink id={place.id} name={place.name} />
        ) : (
          <p className="text-sm text-gray-400">삭제된 가게예요.</p>
        )}
      </div>

      {/* 사유 · 상세 */}
      <p className="mt-3 text-sm">
        <span className="text-gray-500">신고 사유</span>{" "}
        <span className="font-semibold text-gray-900">{report.reason}</span>
      </p>
      {report.detail && <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-gray-600">{report.detail}</p>}

      {/* 처리 결과 */}
      {done && (
        <div
          className={`mt-3 rounded-xl px-3.5 py-3 text-sm ${
            report.status === "resolved" ? "bg-emerald-50" : "bg-gray-100"
          }`}
        >
          <p className={`font-semibold ${report.status === "resolved" ? "text-emerald-700" : "text-gray-700"}`}>
            운영자 처리 결과 · {STATUS_LABEL[report.status]}
          </p>
          {report.reviewed_at && <p className="mt-0.5 text-xs text-gray-500">{formatDateTime(report.reviewed_at)}</p>}
          <p className="mt-1.5 whitespace-pre-line leading-relaxed text-gray-700">
            {report.resolution_note?.trim() || DEFAULT_RESULT[report.status as Exclude<ReportStatus, "pending">]}
          </p>
        </div>
      )}
    </li>
  );
}

function PlaceLink({ id, name }: { id: string; name: string }) {
  return (
    <Link href={`/places/${id}`} className="flex min-h-9 items-center gap-0.5 text-sm font-semibold text-gray-900 active:opacity-70">
      <span className="truncate">{name}</span>
      <ChevronRight size={16} className="shrink-0 text-gray-400" />
    </Link>
  );
}
