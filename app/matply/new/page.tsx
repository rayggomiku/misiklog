import type { Metadata } from "next";
import MatplyEditor from "@/components/matply/MatplyEditor";

export const metadata: Metadata = { title: "맛플리 만들기 | 스푼마크" };

/** 맛플리 만들기 (비로그인도 가능, 저장할 때 로그인). ?placeId= 로 첫 가게를 담은 채 시작 */
export default function NewMatplyPage() {
  return <MatplyEditor id={null} />;
}
