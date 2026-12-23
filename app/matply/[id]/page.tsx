import { Suspense } from "react";
import type { Metadata } from "next";
import MatplyDetail from "@/components/matply/MatplyDetail";
import { fetchPublicMatply } from "@/lib/matplyServer";

type Props = PageProps<"/matply/[id]">;

/** 링크 미리보기 글자 (그림은 opengraph-image.tsx). '나만 보기'는 제목도 내보내지 않는다 */
export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const m = await fetchPublicMatply((await params).id);
  if (!m) return { title: "맛플리 | 스푼마크", robots: { index: false } };
  const title = `${m.is_sponsored ? "[협찬] " : ""}${m.title}`;
  const description = m.description ?? `${m.author.nickname ?? "스푼마크 회원"} 님이 고른 ${m.places.length}곳`;
  return {
    title: `${title} | 맛플리`,
    description,
    openGraph: { title, description, type: "article", siteName: "스푼마크" },
    twitter: { card: "summary_large_image", title, description },
    ...(m.visibility === "public" ? {} : { robots: { index: false } }),
  };
}

export default function MatplyDetailPage({ params }: Props) {
  return (
    <Suspense fallback={<div className="h-14 border-b border-gray-100" aria-hidden />}>
      <ById params={params} />
    </Suspense>
  );
}

async function ById({ params }: Pick<Props, "params">) {
  const { id } = await params;
  return <MatplyDetail key={id} id={id} />;
}
