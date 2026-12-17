import type { NoThrow } from "@scriptc/types"
import { ambiguous, astralSpans, pictographic, wide, zeroWidth } from "./width-data.ts"

const ZERO = 0
const NARROW = 1
const WIDE = 2
const AMBIGUOUS = 3
const PICTOGRAPHIC = 4

// The Basic Multilingual Plane is one lookup; the rest is a binary search over spans.
const plane = new Uint8Array(0x10000).fill(NARROW)
const astralCount = astralSpans.length / 3

function mark(table: readonly number[], kind: number) {
  for (let index = 0; index < table.length; index += 2) {
    const start = table[index] | 0
    const end = table[index + 1] | 0
    const last = end < 0xffff ? end : 0xffff
    if (kind === PICTOGRAPHIC) {
      for (let point = start; point <= last; point++) {
        plane[point] = plane[point] | PICTOGRAPHIC
      }
    } else if (start <= last) {
      plane.fill(kind, start, last + 1)
    }
  }
}

mark(ambiguous, AMBIGUOUS)
mark(wide, WIDE)
mark(zeroWidth, ZERO)
mark(pictographic, PICTOGRAPHIC)

function kindOf(codePoint: number): NoThrow<number> {
  if (codePoint < 0x10000) {
    return plane[codePoint] | 0
  }
  let low = 0
  let high = astralCount - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const at = middle * 3
    if (codePoint < astralSpans[at]) {
      high = middle - 1
    } else if (codePoint > astralSpans[at + 1]) {
      low = middle + 1
    } else {
      return astralSpans[at + 2] | 0
    }
  }
  return NARROW
}

/**
 * Columns a code point takes on its own: 0, 1 or 2. Control characters take 1, because they're
 * drawn as visible symbols. `ambiguousWidth` is how wide East Asian Ambiguous characters are
 * (1, like most terminals and libraries, unless the terminal is set for CJK).
 * @experimental
 */
function codePointWidth(codePoint: number, ambiguousWidth: number = 1): NoThrow<number> {
  return pointWidth(codePoint, ambiguousWidth)
}

function pointWidth(codePoint: number, ambiguousWidth: number): NoThrow<number> {
  const kind = kindOf(codePoint) & 3
  if (kind === AMBIGUOUS) {
    return ambiguousWidth
  }
  return kind
}

/**
 * Whether a code point is an Extended_Pictographic, which a variation selector or a joiner can
 * turn into an emoji.
 * @experimental
 */
function isPictographic(codePoint: number): NoThrow<boolean> {
  return (kindOf(codePoint) & PICTOGRAPHIC) !== 0
}

/** @experimental */
function isRegionalIndicator(codePoint: number): NoThrow<boolean> {
  return codePoint >= 0x1f1e6 && codePoint <= 0x1f1ff
}

export { codePointWidth, isPictographic, isRegionalIndicator, NARROW, pointWidth, WIDE, ZERO }
