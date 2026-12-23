import type { Metadata } from "next";
import MatplyHome from "@/components/matply/MatplyHome";

export const metadata: Metadata = { title: "맛플리 | 스푼마크", description: "동네별로 골라 보는 맛집 모음" };

/** 맛플리 홈: [둘러보기](기본) · [내 맛플리] (?tab=mine) */
export default function MatplyPage() {
  return <MatplyHome />;
}
