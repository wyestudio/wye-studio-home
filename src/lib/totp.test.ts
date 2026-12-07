import { test } from "node:test";
import assert from "node:assert/strict";
import { base32Encode, totpAt, matchTotp, base32Decode } from "@/lib/totp";

// RFC 6238 부록 B 의 SHA-1 시험값(비밀값 "12345678901234567890", 8자리 중 끝 6자리).
const secret = base32Encode(Buffer.from("12345678901234567890"));

test("RFC 6238 시험값", () => {
  assert.equal(totpAt(secret, Math.floor(59 / 30)), "287082");
  assert.equal(totpAt(secret, Math.floor(1111111109 / 30)), "081804");
  assert.equal(totpAt(secret, Math.floor(1234567890 / 30)), "005924");
  assert.equal(totpAt(secret, Math.floor(2000000000 / 30)), "279037");
});

test("base32 왕복", () => {
  assert.equal(base32Decode(secret).toString(), "12345678901234567890");
});

test("앞뒤 한 칸까지만 받는다", () => {
  const now = 1111111109 * 1000;
  assert.equal(matchTotp(secret, "081804", now), Math.floor(1111111109 / 30));
  assert.equal(matchTotp(secret, totpAt(secret, Math.floor(1111111109 / 30) - 1), now), Math.floor(1111111109 / 30) - 1);
  assert.equal(matchTotp(secret, totpAt(secret, Math.floor(1111111109 / 30) - 2), now), null);
  assert.equal(matchTotp(secret, "12345", now), null);
  assert.equal(matchTotp(secret, "abcdef", now), null);
});
