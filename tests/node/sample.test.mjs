import test from "node:test"
import assert from "node:assert"
import { splitSelectors, prefixSelector, scopeSelector } from "../../skills/sample/kit.mjs"

test("a selector list splits at top-level commas only", () => {
  assert.deepStrictEqual(splitSelectors(".a, .b:is(.c, .d), [data-x=\"1,2\"]"), [".a", ".b:is(.c, .d)", "[data-x=\"1,2\"]"])
})

test("a screen's selector goes under .canvas, and the document roots become .canvas", () => {
  assert.strictEqual(prefixSelector(".order-list td"), ".canvas .order-list td")
  assert.strictEqual(prefixSelector("body"), ".canvas")
  assert.strictEqual(prefixSelector("body.popup .title"), ".canvas.popup .title")
  assert.strictEqual(prefixSelector("html body .x"), ".canvas .x")
  assert.strictEqual(prefixSelector(":root"), ".canvas")
  assert.strictEqual(prefixSelector("*"), ".canvas *")
  assert.strictEqual(prefixSelector("bodyless"), ".canvas bodyless")
})

test("a shell's document roots become :scope, the rest stays as it is", () => {
  assert.strictEqual(scopeSelector("body"), ":scope")
  assert.strictEqual(scopeSelector("html body .menu"), ":scope .menu")
  assert.strictEqual(scopeSelector(":root"), ":scope")
  assert.strictEqual(scopeSelector(".top-menu > li"), ".top-menu > li")
})
