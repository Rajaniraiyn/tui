// Turns the per-code-point width and pictographic tables into the inclusive
// [start, end, kind] spans the width lookup binary searches above the Basic
// Multilingual Plane. Used by scripts/generate-width.mjs.
const NARROW = 1
const PICTOGRAPHIC = 4

function astralSpansOf(kind, pictographic) {
  const spans = []
  let start = -1
  let value = NARROW
  for (let point = 0x10000; point <= 0x110000; point++) {
    const next =
      point < 0x110000 ? kind[point] | (pictographic[point] === 1 ? PICTOGRAPHIC : 0) : -1
    if (value !== next) {
      if (start >= 0) {
        spans.push(start, point - 1, value)
        start = -1
      }
      if (next !== NARROW) {
        start = point
      }
      value = next
    }
  }
  return spans
}

export { astralSpansOf }
