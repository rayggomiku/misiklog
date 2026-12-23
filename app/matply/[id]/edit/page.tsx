import { Suspense } from "react";
import type { Metadata } from "next";
import MatplyEditor from "@/components/matply/MatplyEditor";

export const metadata: Metadata = { title: "맛플리 고치기 | 스푼마크", robots: { index: false } };

type Props = PageProps<"/matply/[id]/edit">;

export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<div className="h-14 border-b border-gray-100" aria-hidden />}>
      <ById params={params} />
    </Suspense>
  );
}

async function ById({ params }: Pick<Props, "params">) {
  const { id } = await params;
  return <MatplyEditor key={id} id={id} />;
}
