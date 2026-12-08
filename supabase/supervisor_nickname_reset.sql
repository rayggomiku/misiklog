-- 운영자(슈퍼바이저) 닉네임 초기화 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
-- 먼저 supabase/supervisor_reports.sql (users.role · is_supervisor() · reports 처리 칸) 이 실행돼 있어야 한다.
--
-- RPC reset_user_nickname(p_user_id uuid, p_report_id uuid default null, p_note text default null) → text (새 닉네임)
--  · 슈퍼바이저만 실행 가능 (아니면 42501). 일반 유저의 users 수정 규칙('본인만')·role 보호 트리거는 그대로
--  · 새 닉네임: 앱과 같은 규칙 미식가_xxxx (영문 소문자·숫자, 헷갈리는 l·o·0·1 제외), 다른 유저와 겹치면 다시 생성
--  · p_report_id 를 주면 그 신고를 '처리 완료'로 바꾸고 메모(p_note, 비우면 기본 문구)를 남긴다
--    (처리자·처리 시각은 reports_stamp_review 트리거가 기록)

create or replace function public.reset_user_nickname(
  p_user_id uuid,
  p_report_id uuid default null,
  p_note text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  chars constant text := 'abcdefghijkmnpqrstuvwxyz23456789';
  new_nickname text;
  len int := 4;
  tries int := 0;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null or not public.is_supervisor() then
    raise exception '운영자만 닉네임을 초기화할 수 있어요.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.users where id = p_user_id) then
    raise exception '회원을 찾을 수 없어요.' using errcode = 'P0002';
  end if;
  if note is not null and char_length(note) > 500 then
    raise exception '처리 메모는 500자까지 쓸 수 있어요.' using errcode = '22023';
  end if;

  -- 다른 유저와 겹치지 않는 미식가_xxxx (20번 넘게 겹치면 6자리로)
  loop
    tries := tries + 1;
    if tries > 20 then len := 6; end if;
    select '미식가_' || string_agg(substr(chars, 1 + floor(random() * length(chars))::int, 1), '')
      into new_nickname
      from generate_series(1, len);
    exit when not exists (select 1 from public.users where nickname = new_nickname and id <> p_user_id);
    if tries > 60 then
      raise exception '새 닉네임을 만들지 못했어요. 다시 시도해 주세요.' using errcode = 'P0001';
    end if;
  end loop;

  update public.users set nickname = new_nickname where id = p_user_id;

  if p_report_id is not null then
    update public.reports
       set status = 'resolved',
           resolution_note = coalesce(note, '부적절한 닉네임을 초기화했어요.')
     where id = p_report_id;
  end if;

  return new_nickname;
end;
$$;

revoke execute on function public.reset_user_nickname(uuid, uuid, text) from public, anon;
grant execute on function public.reset_user_nickname(uuid, uuid, text) to authenticated, service_role;
