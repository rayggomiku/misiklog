import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import MfaGate from "@/components/admin/MfaGate";
import { getAdminAccess } from "@/lib/adminGuard";
import { loginHref } from "@/lib/loginNext";

/**
 * 운영자 화면 틀 — 서버에서 권한(운영자 + 2단계 인증)을 확인한 뒤에만 children 을 그린다.
 * 레이아웃은 화면 이동 때 다시 실행되지 않으므로 /admin 아래 page.tsx 마다 이 컴포넌트로 감싼다.
 */
export default function AdminPage({ title, path, children }: { title: string; path: string; children: ReactNode }) {
  return (
    <AdminShell title={title}>
      <Suspense
        fallback={
          <div className="space-y-3 px-4 pt-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-2xl bg-white" />
            ))}
          </div>
        }
      >
        <Guard path={path}>{children}</Guard>
      </Suspense>
    </AdminShell>
  );
}

const BLOCKED = {
  login: { title: "로그인이 필요해요", body: "운영자 계정으로 로그인해 주세요." },
  denied: { title: "접근 권한이 없어요", body: "이 화면은 운영자만 볼 수 있어요." },
  setup: { title: "아직 준비 중이에요", body: "DB 설정(supervisor_reports.sql)을 먼저 실행해 주세요." },
  error: { title: "권한을 확인하지 못했어요", body: "잠시 후 새로고침해 주세요." },
} as const;

async function Guard({ path, children }: { path: string; children: ReactNode }) {
  const access = await getAdminAccess();
  if (access === "ok") return children;
  if (access === "mfa") return <MfaGate />;
  const { title, body } = BLOCKED[access];
  return (
    <div className="flex flex-col items-center px-8 pt-24 text-center">
      <ShieldAlert size={40} className="text-gray-300" />
      <p className="mt-4 text-base font-bold text-gray-900">{title}</p>
      <p className="mt-1.5 text-sm leading-relaxed text-gray-500">{body}</p>
      <Link
        href={access === "login" ? loginHref(path) : "/mypage"}
        replace
        className="mt-6 flex h-12 w-full max-w-[260px] items-center justify-center rounded-xl bg-orange-500 text-sm font-semibold text-white active:bg-orange-600"
      >
        {access === "login" ? "로그인하기" : "마이페이지로 돌아가기"}
      </Link>
    </div>
  );
}
