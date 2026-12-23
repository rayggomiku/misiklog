import { cache } from "react";
import { createClient } from "@supabase/supabase-js";
import { fetchMatply, type Matply } from "@/lib/matply";

/** 비로그인 눈높이로 읽는 맛플리 (링크 미리보기 · 공유 이미지). '나만 보기' · 임시저장은 null */
export const fetchPublicMatply = cache(async (id: string): Promise<Matply | null> => {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  try {
    return await fetchMatply(supabase, id);
  } catch (e) {
    console.error("[matply] 공개 맛플리 조회 실패", e);
    return null;
  }
});
