// Times the search for a link's `]` over a run of brackets, as a paragraph with no link in it
// makes it: a search from each `[` to the end of the text, against one search shared by them.
// `node benchmarks/brackets.ts`.

import { createMarkdown, createStyles } from "../packages/tui/src/index.ts"

const styles = createStyles()

/** A search from every bracket, as each one made it before: how far each one ran, summed. */
function perBracket(source: string) {
  let searches = 0
  let scanned = 0
  for (let at = 0; at < source.length; at++) {
    if (source[at] !== "[") {
      continue
    }
    searches++
    const label = source.indexOf("]", at + 1)
    scanned += label < 0 ? source.length - at : label - at
  }
  return { searches, scanned }
}

/** The same search, resumed where the one before stopped. */
function shared(source: string) {
  let searches = 0
  let scanned = 0
  let from = 0
  for (let at = 0; at < source.length; at++) {
    if (source[at] !== "[") {
      continue
    }
    if (at + 1 > from) {
      searches++
      const label = source.indexOf("]", at + 1)
      scanned += label < 0 ? source.length - at : label - at
      from = label < 0 ? source.length : label
    }
  }
  return { searches, scanned }
}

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

console.log("the label search of a paragraph of brackets with no close")
console.log(
  `  ${"brackets".padStart(8)}  ${"searches before".padStart(15)}  ${"scanned before".padStart(14)}  ` +
    `${"each".padStart(9)}  ${"shared".padStart(8)}  win`,
)
for (const count of [2_000, 32_000]) {
  const source = "[".repeat(count)
  const before = perBracket(source)
  const after = shared(source)
  // The counts are read so the searches can't be dropped as unused work.
  const slow = milliseconds(() => {
    if (perBracket(source).searches === 0) {
      throw new Error("no brackets")
    }
  })
  const quick = milliseconds(() => {
    if (shared(source).searches === 0) {
      throw new Error("no brackets")
    }
  })
  console.log(
    `  ${count.toLocaleString("en-US").padStart(8)}  ${before.searches.toLocaleString("en-US").padStart(15)}  ` +
      `${before.scanned.toLocaleString("en-US").padStart(14)}  ${`${slow.toFixed(3)} ms`.padStart(9)}  ` +
      `${`${quick.toFixed(3)} ms`.padStart(8)}  ` +
      `${Math.round(slow / quick).toLocaleString("en-US")}× faster`,
  )
  console.log(`    the shared search reads ${after.scanned.toLocaleString("en-US")} characters`)
}

for (const count of [2_000, 32_000]) {
  const source = "[".repeat(count)
  createMarkdown(styles).lines(source, 80)
  const layout = milliseconds(() => createMarkdown(styles).lines(source, 80))
  console.log(`one layout of ${count.toLocaleString("en-US")} brackets: ${layout.toFixed(2)} ms`)
}
