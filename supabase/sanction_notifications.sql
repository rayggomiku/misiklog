-- 이용 제한 알림 — Supabase SQL Editor 에서 한 번 실행 (여러 번 실행해도 안전)
-- 먼저 notifications.sql, user_sanctions.sql 이 실행돼 있어야 한다.
--
--  · notifications.kind 에 'sanction' 추가
--  · user_sanction_logs 에 기록이 생기면(= 운영자가 apply_user_sanction / lift_user_sanction 실행) 대상 유저에게 알림
--    - 적용: 제한 종류 · 기간(N일, 만료 일시 KST) 또는 영구 · 사유(있으면)
--    - 해제: 제한이 풀렸다는 안내
--  · 일반 유저는 여전히 알림을 만들 수 없다 (트리거 함수는 security definer, 실행 권한 회수)

-- ─────────────────────────────────────────────
-- 1. 알림 종류에 'sanction' 추가
-- ─────────────────────────────────────────────
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('announcement', 'report_result', 'sanction'));

-- ─────────────────────────────────────────────
-- 2. 제재 이력 → 알림
-- ─────────────────────────────────────────────
create or replace function public.notify_user_sanction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_label text := case when new.sanction_type = 'review' then '리뷰 작성 제한' else '닉네임 변경 제한' end;
  v_what text := case when new.sanction_type = 'review' then '새 리뷰를 작성할' else '닉네임을 바꿀' end;
  v_link text := case when new.sanction_type = 'review' then '/write' else '/mypage?edit=1' end;
  v_period text;
  v_title text;
  v_body text;
begin
  if new.action = 'apply' then
    if new.permanent or new.ends_at is null then
      v_period := '기간: 영구 제한';
    else
      v_period := '기간: ' || coalesce(new.duration_days::text || '일', '')
        || ' (' || to_char(new.ends_at at time zone 'Asia/Seoul', 'YYYY.MM.DD HH24:MI') || ' 까지)';
    end if;
    v_title := v_label || '이 적용되었어요';
    v_body := '운영 정책에 따라 ' || v_what || ' 수 없어요.' || E'\n' || v_period
      || case when nullif(btrim(coalesce(new.reason, '')), '') is not null
              then E'\n' || '사유: ' || btrim(new.reason) else '' end;
  else
    v_title := v_label || '이 해제되었어요';
    v_body := '운영자가 ' || v_label || '을 해제했어요. 이제 다시 ' || v_what || ' 수 있어요.';
  end if;

  insert into public.notifications (user_id, kind, title, body, link, created_by)
  values (new.target_user_id, 'sanction', left(v_title, 50), left(v_body, 500), v_link, new.created_by);
  return new;
end;
$$;

revoke execute on function public.notify_user_sanction() from public, anon, authenticated;

drop trigger if exists user_sanction_logs_notify on public.user_sanction_logs;
create trigger user_sanction_logs_notify
  after insert on public.user_sanction_logs
  for each row execute function public.notify_user_sanction();
