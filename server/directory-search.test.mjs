import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesDirectorySearch } from "../src/utils/directorySearch.ts";

test("directory search ignores case and excess whitespace, and all words must match", () => {
  const fields = ["Demo Doctor", "General Medicine", "REG0002", null];
  assert.equal(matchesDirectorySearch("  DOCTOR   general ", fields), true);
  assert.equal(matchesDirectorySearch("doctor cardiology", fields), false);
  assert.equal(matchesDirectorySearch("   ", [null, undefined]), true);
  assert.equal(matchesDirectorySearch("null", [null, undefined]), false);
});
test("directory search respects supplied criteria and supports partial patient numbers and dates", () => {
  assert.equal(matchesDirectorySearch("pt0002", ["PT0002", "Demo Patient"]), true);
  assert.equal(matchesDirectorySearch("pt0002", ["Demo Patient"]), false);
  assert.equal(matchesDirectorySearch("1994-12", ["1994-12-17"]), true);
  assert.equal(matchesDirectorySearch("1994-12", ["1994-11-17"]), false);
});
test("directory phone search ignores common formatting only when phone is an allowed criterion", () => {
  assert.equal(matchesDirectorySearch("0712345678", ["(071) 234-5678"], "(071) 234-5678"), true);
  assert.equal(matchesDirectorySearch("(071) 234-5678", [], "0712345678"), true);
  assert.equal(matchesDirectorySearch("+94712345678", [], "+94 (71) 234-5678"), true);
  assert.equal(matchesDirectorySearch("0712345678", ["Demo Doctor"]), false);
  assert.equal(matchesDirectorySearch("()", [], "0712345678"), false);
});
test("directory search treats punctuation literally rather than as database wildcards", () => {
  assert.equal(matchesDirectorySearch("%", ["Demo Patient"]), false);
  assert.equal(matchesDirectorySearch("user_name@example.invalid", ["user_name@example.invalid"]), true);
  assert.equal(matchesDirectorySearch("user.name@example.invalid", ["username@example.invalid"]), false);
});
