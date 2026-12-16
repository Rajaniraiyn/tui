// Times drawing unnamed components of one kind in a frame: the id each takes, found by probing
// the frame's ids from suffix 2 every time, against the suffix the frame remembers per kind.
// `node benchmarks/ids.ts`.

import { Button, createTestApp } from "../packages/tui/src/index.ts"

/** The probes and strings one frame spent on the ids, as it looked for each one from 2 again. */
function probing(count: number) {
  const seen = new Set<string>()
  let probes = 0
  let strings = 0
  for (let index = 0; index < count; index++) {
    const base = "button"
    let id = base
    for (let suffix = 2; seen.has((probes++, id)); suffix++) {
      id = `${base}#${suffix}`
      strings++
    }
    seen.add(id)
  }
  return { probes, strings }
}

/** The same frame, with the suffix each kind of component reached kept on it. */
function remembering(count: number) {
  const seen = new Set<string>()
  const suffixes = new Map<string, number>()
  let probes = 0
  let strings = 0
  for (let index = 0; index < count; index++) {
    const base = "button"
    let suffix = suffixes.get(base) ?? 1
    let id = suffix === 1 ? base : `${base}#${suffix}`
    strings += suffix === 1 ? 0 : 1
    while (seen.has((probes++, id))) {
      suffix++
      id = `${base}#${suffix}`
      strings++
    }
    seen.add(id)
    suffixes.set(base, suffix + 1)
  }
  return { probes, strings }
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

/** One settled redraw of an app that draws `count` unnamed buttons, in milliseconds. */
function frame(count: number) {
  const app = createTestApp({
    columns: 20,
    rows: 24,
    view: (drawn) => {
      for (let index = 0; index < count; index++) {
        Button.Root(drawn, { label: "Go", onPress: () => {} }, (root) =>
          Button.Content(root, { x: 0, y: index % 24, columns: 5, rows: 1 }),
        )
      }
    },
  })
  app.screen()
  const started = process.hrtime.bigint()
  app.frame.redraw()
  app.settle()
  return Number(process.hrtime.bigint() - started) / 1e6
}

console.log("the ids of unnamed buttons in one frame")
console.log(
  `  ${"buttons".padStart(8)}  ${"probes before".padStart(13)}  ${"probes after".padStart(12)}  ` +
    `${"probing".padStart(9)}  ${"remembering".padStart(11)}  win`,
)
for (const count of [100, 1_000]) {
  const before = probing(count)
  const after = remembering(count)
  const slow = milliseconds(() => probing(count))
  const quick = milliseconds(() => remembering(count))
  console.log(
    `  ${count.toLocaleString("en-US").padStart(8)}  ` +
      `${before.probes.toLocaleString("en-US").padStart(13)}  ` +
      `${after.probes.toLocaleString("en-US").padStart(12)}  ` +
      `${`${slow.toFixed(3)} ms`.padStart(9)}  ${`${quick.toFixed(3)} ms`.padStart(11)}  ` +
      `${Math.round(slow / quick).toLocaleString("en-US")}× faster`,
  )
}

for (const count of [100, 1_000]) {
  frame(count)
  let best = Infinity
  for (let round = 0; round < 10; round++) {
    best = Math.min(best, frame(count))
  }
  console.log(
    `one frame drawing ${count.toLocaleString("en-US")} unnamed buttons: ${best.toFixed(3)} ms`,
  )
}
