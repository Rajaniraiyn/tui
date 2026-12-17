import assert from "node:assert/strict"
import { test } from "node:test"
import { codePointWidth, isPictographic, unicodeVersion } from "../src/index.ts"
import { ambiguous, pictographic, wide, zeroWidth } from "../src/text/width-data.ts"
import { isRegionalIndicator } from "../src/text/width.ts"

test("a code point is narrow, wide or zero columns", () => {
  assert.equal(codePointWidth(0x41), 1, "a")
  assert.equal(codePointWidth(0x6f22), 2, "漢")
  assert.equal(codePointWidth(0x1f600), 2, "an astral emoji")
  assert.equal(codePointWidth(0x200b), 0, "a zero width space")
  assert.equal(codePointWidth(0x0301), 0, "a combining acute accent")
  assert.equal(codePointWidth(0x1b), 1, "a control character is drawn as one symbol")
})

test("ambiguous code points take the width asked for, one by default", () => {
  assert.equal(codePointWidth(0x00b1), 1, "± is ambiguous")
  assert.equal(codePointWidth(0x00b1, 2), 2)
  assert.equal(codePointWidth(0x6f22, 2), 2, "a wide character stays wide")
})

test("pictographic and regional indicator checks", () => {
  assert.ok(isPictographic(0x2764), "a heart is pictographic")
  assert.ok(isPictographic(0x1f600), "a grinning face is pictographic")
  assert.ok(!isPictographic(0x41), "a letter is not")
  assert.ok(isRegionalIndicator(0x1f1ef))
  assert.ok(isRegionalIndicator(0x1f1f5))
  assert.ok(!isRegionalIndicator(0x41))
  assert.ok(!isRegionalIndicator(0x1f600))
})

test("the width tables say which Unicode version they were built from", () => {
  assert.match(unicodeVersion, /^\d+\.\d+\.\d+$/)
})

test("every astral code point gets its width and flag from the tables", () => {
  const widths = [
    { table: ambiguous, kind: 3 },
    { table: wide, kind: 2 },
    { table: zeroWidth, kind: 0 },
  ]
  const widthCursor = [0, 0, 0]
  let flagCursor = 0
  let wrong = 0
  for (let point = 0x10000; point <= 0x10ffff; point++) {
    let kind = 1
    for (let index = 0; index < widths.length; index++) {
      const table = widths[index].table
      let at = widthCursor[index]
      while (at + 1 < table.length && table[at + 1] < point) {
        at += 2
      }
      widthCursor[index] = at
      if (at + 1 < table.length && table[at] <= point) {
        kind = widths[index].kind
      }
    }
    while (flagCursor + 1 < pictographic.length && pictographic[flagCursor + 1] < point) {
      flagCursor += 2
    }
    const flag = flagCursor + 1 < pictographic.length && pictographic[flagCursor] <= point
    if (codePointWidth(point) !== (kind === 3 ? 1 : kind) || isPictographic(point) !== flag) {
      wrong++
    }
  }
  assert.equal(wrong, 0, "the astral spans match the tables they are generated from")
})
