// Times a word move back over one long token, as Alt+B, Ctrl+Left, Alt+Backspace and Ctrl+W
// make it. `walk back` steps over the clusters from the start of the line for every cluster it
// moves back over; the code under `pnpm bench`-style test does one pass to the cursor.
// `node benchmarks/word-before.ts`.

import { clusterAt, clusterEnd, createTextEditing, type Key } from "../packages/tui/src/index.ts"

const { edit } = createTextEditing()

function wordKey(): Key {
  return {
    name: "char",
    text: "b",
    ctrl: false,
    alt: true,
    shift: false,
    base: "b",
    event: "press",
    alone: true,
  }
}

const isWordChar = (char: string) =>
  char !== "" && !/\s/.test(char) && !/[.,;:!?'"()[\]{}<>/\\|`~@#$%^&*+=-]/.test(char)

/** The word move as it reads the line one cluster at a time, each from the start. */
function walkBack(text: string, index: number) {
  const previous = (from: number) => {
    let at = 0
    let before = 0
    while (at < from && at < text.length) {
      before = at
      at = clusterEnd(clusterAt(text, at))
    }
    return before
  }
  let at = index
  while (at > 0 && !isWordChar(text[previous(at)] ?? "")) {
    at = previous(at)
  }
  while (at > 0 && isWordChar(text[previous(at)] ?? "")) {
    at = previous(at)
  }
  return at
}

function current(text: string, index: number) {
  const next = edit({ value: text, cursor: index }, wordKey())
  return next ? next.cursor : index
}

/** The fastest of `rounds` runs, in milliseconds. */
function milliseconds(run: () => void, rounds = 5) {
  let best = Infinity
  for (let round = 0; round < rounds; round++) {
    const started = process.hrtime.bigint()
    run()
    const took = Number(process.hrtime.bigint() - started) / 1e6
    if (took < best) {
      best = took
    }
  }
  return best
}

function report(length: number) {
  const value = `paste ${"x".repeat(length)}`
  const cursor = value.length
  const walked = milliseconds(() => walkBack(value, cursor), length >= 32_000 ? 1 : 5)
  const passed = milliseconds(() => current(value, cursor), 5)
  const where = `${length.toLocaleString("en-US")} characters`
  console.log(
    `  ${where.padStart(14)}  ${walked.toFixed(2).padStart(9)} ms  ${passed.toFixed(2).padStart(6)} ms  ` +
      `${Math.round(walked / passed).toLocaleString("en-US")}× faster`,
  )
}

console.log("Alt+B at the end of one spaceless token")
console.log(
  `  ${"token".padStart(14)}  ${"walk back".padStart(12)}  ${"one pass".padStart(9)}  win`,
)
for (const length of [1_000, 2_000, 8_000, 32_000]) {
  report(length)
}
