import { Suspense } from "react";
import type { Metadata } from "next";
import MatplyExport from "@/components/matply/MatplyExport";

export const metadata: Metadata = { title: "이미지 만들기 | 스푼마크", robots: { index: false } };

type Props = PageProps<"/matply/[id]/images">;

export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<div className="h-14 border-b border-gray-100" aria-hidden />}>
      <ById params={params} />
    </Suspense>
  );
}

async function ById({ params }: Pick<Props, "params">) {
  const { id } = await params;
  return <MatplyExport key={id} id={id} />;
}
