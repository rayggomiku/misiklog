import localFont from "next/font/local";

/** 맛플리 화면·이미지는 Pretendard 하나만 쓴다 (다른 화면의 글꼴은 그대로) */
const pretendard = localFont({
  src: "../../assets/fonts/PretendardVariable.woff2",
  weight: "45 920",
  display: "swap",
  preload: false, // 약 2MB — 글자를 먼저 보여 주고 뒤에 바꾼다
  fallback: ["-apple-system", "Apple SD Gothic Neo", "sans-serif"],
});

export default function MatplyLayout({ children }: LayoutProps<"/matply">) {
  return <div className={`${pretendard.className} tabular-nums`}>{children}</div>;
}
