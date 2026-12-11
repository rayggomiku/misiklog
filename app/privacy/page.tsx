import type { Metadata } from "next";
import { InfoPageShell, PolicyBody } from "@/components/PolicyDocument";
import { PRIVACY_POLICY } from "@/lib/terms";

export const metadata: Metadata = { title: "개인정보처리방침 · 스푼마크" };

/** 개인정보처리방침 전문 (설정 > 안내 > 개인정보처리방침, 온보딩 동의 화면) */
export default function PrivacyPage() {
  return (
    <InfoPageShell title={PRIVACY_POLICY.title}>
      <PolicyBody doc={PRIVACY_POLICY} />
    </InfoPageShell>
  );
}
