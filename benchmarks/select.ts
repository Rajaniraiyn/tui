// Times the value lookups one open Select frame makes, on lists of 1,000 and 10,000 items: with a
// scan of the items for every lookup, as each drawn row did, and with the frame's answers kept for
// the frame. `node benchmarks/select.ts`.

import { createTestApp, Select } from "../packages/tui/src/index.ts"

const rows = 3
const chosen = ""
const current = ""

type Item = { value: string; label: string }

function items(count: number) {
  const list: Item[] = []
  for (let index = 0; index < count; index++) {
    list.push({ value: `item-${index}`, label: `Item ${index}` })
  }
  return list
}

/** The lookups one frame made before: the field's, the list's and each drawn row's, all scanning. */
function scanned(list: readonly Item[], reads: { count: number }) {
  const some = (value: string) =>
    list.some((item) => {
      reads.count++
      return item.value === value
    })
  const label = (value: string) => {
    const item = list.find((candidate) => {
      reads.count++
      return candidate.value === value
    })
    return item ? item.label || item.value : ""
  }
  const index = () => {
    if (!some(current)) {
      some(chosen)
    }
    return list.findIndex((item) => {
      reads.count++
      return item.value === current
    })
  }
  some(chosen)
  label(chosen)
  index()
  for (let row = 0; row < rows; row++) {
    some(chosen)
    index()
    some(chosen)
    index()
  }
}

/** The same lookups, each value looked for once in the frame. */
function cached(list: readonly Item[], reads: { count: number }) {
  const places = new Map<string, number>()
  const indexOf = (value: string) => {
    const known = places.get(value)
    if (known !== undefined) {
      return known
    }
    let at = -1
    for (let index = 0; index < list.length; index++) {
      reads.count++
      if (list[index]?.value === value) {
        at = index
        break
      }
    }
    places.set(value, at)
    return at
  }
  const some = (value: string) => indexOf(value) >= 0
  const label = (value: string) => {
    const at = indexOf(value)
    const item = at < 0 ? undefined : list[at]
    return item ? item.label || item.value : ""
  }
  const index = () => {
    if (!some(current)) {
      some(chosen)
    }
    return indexOf(current)
  }
  some(chosen)
  label(chosen)
  index()
  for (let row = 0; row < rows; row++) {
    some(chosen)
    index()
    some(chosen)
    index()
  }
}

function milliseconds(run: () => void, rounds = 20) {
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

/** One settled redraw of an open select with `list`: the milliseconds inside it. */
function frame(list: readonly Item[]) {
  const app = createTestApp({
    columns: 40,
    rows: rows + 1,
    view: (drawn) =>
      Select.Root(drawn, { id: "pick", items: list, defaultOpen: true }, (root) =>
        Select.Content(root, drawn.rect),
      ),
  })
  app.screen()
  const started = process.hrtime.bigint()
  app.frame.redraw()
  app.settle()
  return Number(process.hrtime.bigint() - started) / 1e6
}

console.log("one open frame's value lookups")
console.log(
  `  ${"items".padStart(7)}  ${"reads before".padStart(13)}  ${"reads after".padStart(12)}  ` +
    `${"scanning".padStart(9)}  ${"cached".padStart(8)}  win`,
)
for (const count of [1_000, 10_000]) {
  const list = items(count)
  const before = { count: 0 }
  const after = { count: 0 }
  scanned(list, before)
  cached(list, after)
  const slow = milliseconds(() => scanned(list, { count: 0 }))
  const quick = milliseconds(() => cached(list, { count: 0 }))
  console.log(
    `  ${count.toLocaleString("en-US").padStart(7)}  ` +
      `${before.count.toLocaleString("en-US").padStart(13)}  ` +
      `${after.count.toLocaleString("en-US").padStart(12)}  ` +
      `${`${slow.toFixed(3)} ms`.padStart(9)}  ${`${quick.toFixed(3)} ms`.padStart(8)}  ` +
      `${Math.round(slow / quick).toLocaleString("en-US")}× faster`,
  )
}

for (const count of [1_000, 10_000]) {
  const list = items(count)
  frame(list)
  let best = Infinity
  for (let round = 0; round < 10; round++) {
    best = Math.min(best, frame(list))
  }
  console.log(`one open frame of ${count.toLocaleString("en-US")} items: ${best.toFixed(3)} ms`)
}
