/** 스켈레톤 조각 (회색 깜빡이는 사각형). loading.tsx 들이 함께 쓴다 */
export default function Bone({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-xl bg-gray-200/70 ${className}`} />;
}
