import type { Metadata } from "next";
import { InfoPageShell, PolicyBody } from "@/components/PolicyDocument";
import { TERMS_OF_SERVICE } from "@/lib/terms";

export const metadata: Metadata = { title: "이용약관 · 스푼마크" };

/** 이용약관 전문 (설정 > 안내 > 이용약관, 온보딩 동의 화면) */
export default function TermsPage() {
  return (
    <InfoPageShell title={TERMS_OF_SERVICE.title}>
      <PolicyBody doc={TERMS_OF_SERVICE} />
    </InfoPageShell>
  );
}
