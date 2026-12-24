// 계정 분리 규칙: 권한 판정 · 문의처 · 소스 코드에 개인 메일/이메일 비교가 다시 들어오지 않는지.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { decideAdminAccess } from "@/lib/adminAccess";
import { loginHref, safeNextPath } from "@/lib/loginNext";
import { cleanCode, mfaErrorMessage } from "@/lib/mfa";
import { parseSupport, supportHref, supportText } from "@/lib/support";

describe("운영자 화면 권한 판정", () => {
  const op = { userId: "u1", role: "supervisor", aal: "aal2" };
  test("운영자 + 2단계 인증 완료만 통과", () => assert.equal(decideAdminAccess(op), "ok"));
  test("비로그인", () => assert.equal(decideAdminAccess({ ...op, userId: null }), "login"));
  test("일반 유저는 2단계 인증을 했어도 거부", () => assert.equal(decideAdminAccess({ ...op, role: "user" }), "denied"));
  test("역할을 읽지 못했으면 거부", () => {
    assert.equal(decideAdminAccess({ ...op, role: null }), "denied");
    assert.equal(decideAdminAccess({ ...op, role: undefined }), "denied");
  });
  test("운영자라도 1단계 로그인만 했으면 2단계 인증으로", () => {
    for (const aal of ["aal1", null, undefined, ""]) assert.equal(decideAdminAccess({ ...op, aal }), "mfa");
  });
  test("권한 조회가 실패하면 역할 값이 있어도 통과시키지 않는다", () => {
    assert.equal(decideAdminAccess({ ...op, errorCode: "42703" }), "setup");
    assert.equal(decideAdminAccess({ ...op, errorCode: "unknown" }), "error");
    assert.equal(decideAdminAccess({ ...op, errorCode: "" }), "error");
  });
  test("로그인 후 운영자 화면으로 돌아올 수 있다", () => {
    assert.equal(loginHref("/admin/security"), "/login?next=%2Fadmin%2Fsecurity");
    assert.equal(safeNextPath("/admin/reports"), "/admin/reports");
  });
});

describe("공개 문의처", () => {
  test("설정하면 그대로 쓴다", () => {
    const s = parseSupport(" help@example.com ", "https://example.com/ask");
    assert.deepEqual(s, { email: "help@example.com", channelUrl: "https://example.com/ask" });
    assert.equal(supportText(s), "help@example.com · https://example.com/ask");
    assert.equal(supportHref(s), "https://example.com/ask");
    assert.match(supportHref({ ...s, channelUrl: null })!, /^mailto:help@example\.com\?subject=/);
  });
  test("없거나 틀리면 안내 문구, 링크 없음", () => {
    for (const s of [parseSupport(undefined, undefined), parseSupport("", ""), parseSupport("메일아님", "javascript:alert(1)"), parseSupport("a@b.com?bcc=x@y.com", "http://example.com")]) {
      assert.deepEqual(s, { email: null, channelUrl: null });
      assert.match(supportText(s), /준비하고 있어요/);
      assert.equal(supportHref(s), null);
    }
  });
});

describe("인증번호 입력", () => {
  test("숫자 6자리만", () => {
    assert.equal(cleanCode("123 456"), "123456");
    assert.equal(cleanCode("12a34567"), "123456");
  });
  test("모르는 에러도 안내 문구가 있다", () => {
    assert.ok(mfaErrorMessage(null));
    assert.match(mfaErrorMessage({ code: "mfa_verification_failed" }), /맞지 않아요/);
  });
});

describe("소스 코드 검사", () => {
  const files = ["app", "components", "lib", "content"]
    .flatMap((dir) => readdirSync(dir, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile() && /\.(tsx?|json)$/.test(f.name))
    .map((f) => path.join(f.parentPath, f.name));
  const hits = (re: RegExp) => files.filter((f) => re.test(readFileSync(f, "utf8")));

  test("이메일 주소를 코드에 적지 않는다", () => assert.deepEqual(hits(/[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}/i), []));
  test("이메일로 권한을 판정하지 않는다", () =>
    assert.deepEqual(hits(/\.email\s*(===?|!==?)|ADMIN_EMAIL|SUPERVISOR_EMAIL|(user|claims)\??\.email\b/), []));
  test("관리자 키는 화면 코드(use client)에서 쓰지 않는다", () => {
    const client = files.filter((f) => /^\s*"use client"/.test(readFileSync(f, "utf8")));
    assert.ok(client.length > 0);
    assert.deepEqual(client.filter((f) => /supabase\/admin|SECRET_KEY|SERVICE_ROLE/.test(readFileSync(f, "utf8"))), []);
  });
  test("/admin 아래 모든 화면은 AdminPage 로 감싼다", () => {
    const pages = files.filter((f) => /^app[\\/]admin[\\/].*page\.tsx$/.test(f));
    assert.equal(pages.length, 3);
    for (const f of pages) assert.match(readFileSync(f, "utf8"), /<AdminPage /, f);
  });
});
