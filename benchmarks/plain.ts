// Times the rows of a plain frame: built and trimmed twice, once to find the last row with
// anything on it and once to write them, against building each once and keeping it.
// `node benchmarks/plain.ts`.

import {
  type Cells,
  createCells,
  createRenderer,
  createStyles,
  write,
} from "../packages/tui/src/index.ts"
import { rowText } from "../packages/tui/src/cells/cells.ts"

const styles = createStyles()

function frameCells(columns: number, rows: number) {
  const cells = createCells(columns, rows)
  for (let row = 0; row < rows; row++) {
    const text = row % 3 === 0 ? "" : `row ${row} of a plain frame, with 漢字 and 👍🏽`
    write(cells, 0, row, text.slice(0, columns), styles.style({ bold: row === 0 }))
  }
  return cells
}

/** The rows as the frame built them before: one pass to find the last, one to write them. */
function builtTwice(cells: Cells) {
  let last = -1
  for (let y = 0; y < cells.rows; y++) {
    if (rowText(cells, y).trimEnd().length > 0) {
      last = y
    }
  }
  let length = 0
  for (let y = 0; y <= last; y++) {
    length += rowText(cells, y).trimEnd().length
  }
  return length
}

/** The rows as the frame builds them now: trimmed in the scan, written from it. */
function builtOnce(cells: Cells) {
  const rows: string[] = []
  rows.length = cells.rows
  let last = -1
  for (let y = 0; y < cells.rows; y++) {
    const line = rowText(cells, y).trimEnd()
    rows[y] = line
    if (line.length > 0) {
      last = y
    }
  }
  let length = 0
  for (let y = 0; y <= last; y++) {
    length += (rows[y] ?? "").length
  }
  return length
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

console.log("the rows of one plain frame")
console.log(
  `  ${"frame".padStart(12)}  ${"builds before".padStart(13)}  ${"builds after".padStart(12)}  ` +
    `${"twice".padStart(9)}  ${"once".padStart(9)}  win`,
)
for (const [columns, rows] of [
  [80, 24],
  [240, 80],
]) {
  const cells = frameCells(columns, rows)
  const slow = milliseconds(() => builtTwice(cells))
  const quick = milliseconds(() => builtOnce(cells))
  console.log(
    `  ${`${columns} by ${rows}`.padStart(12)}  ${String(rows * 2).padStart(13)}  ` +
      `${String(rows).padStart(12)}  ${`${slow.toFixed(3)} ms`.padStart(9)}  ` +
      `${`${quick.toFixed(3)} ms`.padStart(9)}  ` +
      `${Math.round(slow / quick).toLocaleString("en-US")}× faster`,
  )
}

for (const [columns, rows] of [
  [80, 24],
  [240, 80],
]) {
  const cells = frameCells(columns, rows)
  const renderer = createRenderer(styles, { plain: true })
  renderer.render(cells)
  const render = milliseconds(() => renderer.render(cells))
  console.log(`one plain frame of ${columns} by ${rows}: ${render.toFixed(4)} ms`)
}
