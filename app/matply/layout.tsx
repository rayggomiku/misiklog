/** 맛플리 화면: 글꼴은 루트 레이아웃의 Pretendard 를 그대로 쓰고, 숫자 폭만 고정 (이미지 글꼴은 lib/matplyImages.tsx) */
export default function MatplyLayout({ children }: LayoutProps<"/matply">) {
  return <div className="tabular-nums">{children}</div>;
}
