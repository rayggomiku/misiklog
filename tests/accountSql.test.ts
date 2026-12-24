// supabase/*.sql 을 실제 Postgres(메모리, PGlite)에 순서대로 실행하고 계정 분리·감사 로그·2단계 인증 강제를 확인한다.
// Supabase 가 제공하는 auth 스키마 · 역할 · 기본 권한만 아래에서 흉내 낸다. 네트워크·실제 DB 는 쓰지 않는다.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const SUPABASE_STUB = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}');
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade, status text);
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select auth.jwt() ->> 'role' $$;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;`;

const FILES = [
  "schema", "menus", "hall_of_fame", "badges", "spoon_grade", "spoon_grade_9", "menu_photos", "reports", "reference_rating",
  "menus_open_edit", "withdraw_fix", "place_edits", "beta_rating", "review_multi", "quick_rating", "business_hours",
  "supervisor_reports", "supervisor_nickname_reset", "nickname_reset_logs", "notifications", "user_sanctions",
  "sanction_notifications", "terms_consent", "my_town", "users_privacy", "input_guards", "withdraw_report_fix", "matply", "matply_frames",
];
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const [OP, USER, OTHER, TESTER, PLACE, REVIEW, REPORT] = [1, 2, 3, 4, 5, 6, 7].map(id);

let db: PGlite;
const run = (file: string) => db.exec(readFileSync(`supabase/${file}.sql`, "utf8"));

type Who = { role: "anon" | "authenticated" | "service_role"; sub?: string; aal?: string };
const as1 = (sub: string): Who => ({ role: "authenticated", sub, aal: "aal1" });
const as2 = (sub: string): Who => ({ role: "authenticated", sub, aal: "aal2" });
const ANON: Who = { role: "anon" };
const SERVICE: Who = { role: "service_role" };

/** API 요청 한 번처럼: 역할 + 토큰을 넣고 실행 */
async function q<T = Record<string, unknown>>(who: Who, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(who)]);
    await tx.exec(`set local role ${who.role}`);
    const res = await tx.query<T>(sql, params);
    return { rows: res.rows, count: res.affectedRows ?? 0 };
  });
}
const denied = (p: Promise<unknown>, code = "42501") => assert.rejects(p, (e: { code?: string }) => (assert.equal(e.code, code), true));
const logs = async (action: string) =>
  (await db.query<{ actor_id: string | null; actor_kind: string; actor_aal: string | null; target_id: string | null; metadata: Record<string, unknown> }>(
    "select * from public.admin_audit_logs where action = $1 order by id", [action])).rows;

before(async () => {
  db = await PGlite.create();
  await db.exec(SUPABASE_STUB);
  for (const f of FILES) {
    try {
      await run(f);
    } catch (e) {
      throw new Error(`${f}.sql 실행 실패: ${(e as Error).message}`);
    }
  }
  await run("account_separation");
  await run("account_separation"); // 두 번 실행해도 안전
  for (const u of [OP, USER, OTHER, TESTER]) await db.query("insert into auth.users (id, email) values ($1, $2)", [u, `${u}@example.com`]);
  await db.exec(`
    update public.users set nickname = '회원' || right(id::text, 1);
    update public.users set role = 'supervisor' where id = '${OP}';
    update public.users set is_test_account = true where id = '${TESTER}';
    insert into public.places (id, name, lat, lng) values ('${PLACE}', '가게', 37.5, 127);
    insert into public.reviews (id, user_id, place_id, rating) values ('${REVIEW}', '${USER}', '${PLACE}', 4);
    insert into public.reports (id, reporter_id, target_type, target_id, reason) values ('${REPORT}', '${OTHER}', 'review', '${REVIEW}', '기타');`);
});
after(() => db.close());

describe("역할 보호", () => {
  const roleOf = async (u: string) => (await db.query<{ role: string; is_test_account: boolean }>("select role, is_test_account from public.users where id = $1", [u])).rows[0];
  test("일반 유저가 자기 role·테스트 표시를 바꿔도 그대로", async () => {
    await q(as2(USER), "update public.users set role = 'supervisor', is_test_account = true, nickname = '새이름' where id = $1", [USER]);
    assert.deepEqual(await roleOf(USER), { role: "user", is_test_account: false });
  });
  test("테스트 계정은 스스로 테스트 표시를 뗄 수 없다", async () => {
    await q(as1(TESTER), "update public.users set is_test_account = false where id = $1", [TESTER]);
    assert.equal((await roleOf(TESTER)).is_test_account, true);
  });
  test("서버 키로도 운영자 지정 불가, 다른 칸 수정은 가능", async () => {
    await denied(q(SERVICE, "update public.users set role = 'supervisor' where id = $1", [USER]));
    await q(SERVICE, "update public.users set avatar_url = null where id = $1", [USER]);
  });
  test("SQL Editor 에서도 테스트 계정은 운영자가 될 수 없다", () =>
    denied(db.query("update public.users set role = 'supervisor' where id = $1", [TESTER]), "23514"));
  test("운영자 지정이 감사 로그에 남는다", async () => {
    const [row] = await logs("account.role_changed");
    assert.equal(row.target_id, OP);
    assert.equal(row.actor_kind, "database");
    assert.deepEqual(row.metadata, { from: "user", to: "supervisor" });
    assert.equal((await logs("account.test_flag_changed")).length, 1);
  });
});

describe("테스트 계정 프로필 숨김", () => {
  const seen = async (who: Who) => (await q<{ id: string }>(who, "select id from public.users order by id")).rows.map((r) => r.id);
  test("비로그인·일반 유저에게 안 보이고, 본인·운영자에게는 보인다", async () => {
    assert.deepEqual(await seen(ANON), [OP, USER, OTHER]);
    assert.deepEqual(await seen(as1(USER)), [OP, USER, OTHER]);
    assert.deepEqual(await seen(as1(TESTER)), [OP, USER, OTHER, TESTER]);
    assert.deepEqual(await seen(as1(OP)), [OP, USER, OTHER, TESTER]);
  });
  test("role·테스트 표시 칸은 조회할 수 없다", async () => {
    await denied(q(as1(USER), "select role from public.users"));
    await denied(q(as1(USER), "select is_test_account from public.users"));
  });
  test("별점 뷰는 비로그인도 그대로 읽는다", async () =>
    assert.equal((await q(ANON, "select * from public.place_stats")).rows.length, 1));
});

describe("일반 유저의 운영자 기능 차단", () => {
  test("RPC 거부", async () => {
    await denied(q(as2(USER), "select public.send_notification('제목', '내용')"));
    await denied(q(as2(USER), "select public.apply_user_sanction($1, '{review}', 7)", [OTHER]));
    await denied(q(as2(USER), "select public.reset_user_nickname($1)", [OTHER]));
    await denied(q(as2(USER), "select * from public.get_user_sanctions(array[$1]::uuid[])", [OTHER]));
    await denied(q(ANON, "select public.send_notification('제목', '내용')"));
  });
  test("남의 신고·리뷰·감사 로그", async () => {
    assert.equal((await q(as2(USER), "select id from public.reports")).rows.length, 0);
    assert.equal((await q(as2(OTHER), "delete from public.reviews where id = $1", [REVIEW])).count, 0);
    assert.equal((await q(as2(USER), "select id from public.admin_audit_logs")).rows.length, 0);
    await denied(q(ANON, "select id from public.admin_audit_logs"));
  });
});

describe("감사 로그", () => {
  test("위조·수정·삭제 불가 (운영자·서버 키·SQL Editor 모두)", async () => {
    await denied(q(as2(OP), "select public.log_admin_action('fake.action', null, null)"));
    for (const who of [as2(OP), SERVICE]) {
      await denied(q(who, "insert into public.admin_audit_logs (actor_kind, action) values ('user', 'fake.action')"));
      await denied(q(who, "update public.admin_audit_logs set action = 'fake.action'"));
      await denied(q(who, "delete from public.admin_audit_logs"));
    }
    await denied(db.query("delete from public.admin_audit_logs"));
    await denied(db.query("truncate public.admin_audit_logs"));
  });
  test("알림: 전체·특정 발송은 한 줄씩, 빈 목록은 거부", async () => {
    await denied(q(as2(OP), "select public.send_notification('제목', '내용', null, '{}')"), "22023");
    await q(as2(OP), "select public.send_notification('전체', '내용')");
    await q(as2(OP), "select public.send_notification('한명', '내용', '/mypage', array[$1]::uuid[])", [USER]);
    const rows = await logs("notification.sent");
    assert.deepEqual(rows.map((r) => [r.actor_id, r.actor_aal, r.target_id, r.metadata.recipients]), [[OP, "aal2", null, 4], [OP, "aal2", USER, 1]]);
  });
  test("제재·닉네임·신고 처리", async () => {
    await q(as2(OP), "select public.apply_user_sanction($1, '{review,nickname}', 7, '사유', $2)", [USER, REPORT]);
    await q(as2(OP), "select public.lift_user_sanction($1, '{review}')", [USER]);
    await q(as2(OP), "select public.reset_user_nickname($1)", [OTHER]);
    await q(as2(OP), "select public.revert_nickname_reset((select id from public.nickname_reset_logs limit 1))");
    await q(as2(OP), "update public.reports set status = 'dismissed' where id = $1", [REPORT]);
    assert.equal((await logs("sanction.applied")).length, 2);
    assert.equal((await logs("sanction.lifted")).length, 1);
    assert.equal((await logs("nickname.reset")).length, 1);
    assert.equal((await logs("nickname.reverted")).length, 1);
    assert.deepEqual((await logs("report.reviewed")).map((r) => [r.metadata.from, r.metadata.to]), [["pending", "resolved"], ["resolved", "dismissed"]]);
  });
  test("남의 글 삭제만 기록하고 본인 삭제·탈퇴는 기록하지 않는다", async () => {
    await db.exec(`insert into public.reviews (id, user_id, place_id, rating) values ('${id(8)}', '${OTHER}', '${PLACE}', 3)`);
    await q(as1(OTHER), "delete from public.reviews where id = $1", [id(8)]);
    assert.equal((await logs("content.review_deleted")).length, 0);
    await q(as2(OP), "delete from public.reviews where id = $1", [REVIEW]);
    const [row] = await logs("content.review_deleted");
    assert.deepEqual([row.actor_id, row.target_id, row.metadata.author_id], [OP, REVIEW, USER]);

    await db.exec(`
      insert into public.matplies (id, user_id, title, status, visibility) values
        ('${id(8)}', '${USER}', '목록', 'published', 'public'), ('${id(9)}', '${USER}', '목록2', 'published', 'public');
      insert into public.matply_comments (id, matply_id, user_id, body) values
        ('${id(8)}', '${id(8)}', '${OTHER}', '하나'), ('${id(9)}', '${id(9)}', '${OTHER}', '둘');`);
    await q(as2(OP), "select public.set_matply_team_pick($1, true)", [id(8)]);
    assert.equal((await logs("content.team_pick_changed")).length, 1);
    await q(as2(OP), "delete from public.matply_comments where id = $1", [id(8)]);
    await q(as1(USER), "delete from public.matply_comments where id = $1", [id(9)]); // 맛플리 주인
    assert.equal((await logs("content.comment_deleted")).length, 1);
    await q(as2(OP), "select public.delete_matply($1)", [id(8)]);
    assert.equal((await logs("content.matply_deleted")).length, 1);
  });
  test("일반 회원 탈퇴는 그대로 되고, 남은 기록도 유지된다", async () => {
    const before = (await db.query("select 1 from public.admin_audit_logs")).rows.length;
    await db.query("delete from auth.users where id = $1", [OTHER]);
    assert.equal((await db.query("select 1 from public.admin_audit_logs")).rows.length, before);
  });
});

describe("운영자 2단계 인증 강제 (supervisor_mfa.sql)", () => {
  test("등록하지 않은 운영자가 있으면 멈추고 아무것도 바꾸지 않는다", async () => {
    await assert.rejects(run("supervisor_mfa"), /2단계 인증을 등록하지 않은 운영자/);
    await db.exec("rollback");
    await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'unverified')", [OP]);
    await assert.rejects(run("supervisor_mfa"), /2단계 인증을 등록하지 않은 운영자/);
    await db.exec("rollback");
    assert.equal((await q<{ ok: boolean }>(as1(OP), "select public.is_supervisor() as ok")).rows[0].ok, true);
  });
  test("켜면 2단계 인증을 마친 운영자만 통과", async () => {
    await db.query("update auth.mfa_factors set status = 'verified' where user_id = $1", [OP]);
    await run("supervisor_mfa");
    await run("supervisor_mfa");
    const ok = async (who: Who) => (await q<{ ok: boolean }>(who, "select public.is_supervisor() as ok")).rows[0].ok;
    assert.equal(await ok(as2(OP)), true);
    assert.equal(await ok(as1(OP)), false);
    assert.equal(await ok({ role: "authenticated", sub: OP }), false);
    assert.equal(await ok(as2(USER)), false);
  });
  test("1단계 운영자는 신고·감사 로그·발송 모두 막히지만, 자기 역할은 읽어 등록 화면으로 갈 수 있다", async () => {
    await denied(q(as1(OP), "select public.send_notification('제목', '내용')"));
    assert.equal((await q(as1(OP), "select id from public.admin_audit_logs")).rows.length, 0);
    assert.ok((await q(as2(OP), "select id from public.admin_audit_logs")).rows.length > 0);
    assert.equal((await q<{ role: string }>(as1(OP), "select role from public.get_my_account()")).rows[0].role, "supervisor");
  });
  test("일반 유저의 조회·프로필 수정·리뷰는 그대로", async () => {
    await db.query("update public.users set nickname_lock_until = null where id = $1", [USER]);
    assert.equal((await q(as1(USER), "update public.users set nickname = '바뀐이름' where id = $1", [USER])).count, 1);
    assert.equal((await q(as1(USER), "insert into public.reviews (user_id, place_id, rating) values ($1, $2, 4.5)", [USER, PLACE])).count, 1);
    assert.ok((await q(ANON, "select id from public.users")).rows.length > 0);
  });
  test("운영자 탈퇴도 감사 로그에 남는다", async () => {
    await db.query("delete from auth.users where id = $1", [OP]);
    assert.equal((await logs("account.supervisor_deleted"))[0].target_id, OP);
  });
});
