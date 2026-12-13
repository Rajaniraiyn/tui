import assert from "node:assert/strict"
import { test } from "node:test"
import { createAgent } from "../src/agent/agent.ts"
import { createTestApp, Table, type TableRow } from "../src/index.ts"

const columns = [
  { label: "Name" },
  { label: "Status", width: 8 },
  { label: "Took", width: 5, align: "right" as const },
]
const rows: TableRow[] = [
  { value: "a", cells: ["lint", "passed", "3s"] },
  { value: "b", cells: ["test-unit-and-integration", "failed", "41s"] },
  { value: "c", cells: ["build", "running", ""] },
]

test("a table lays its columns out in its width, scrolls, and picks a row", () => {
  const picked: string[] = []
  const app = createTestApp({
    columns: 26,
    rows: 3,
    view: (frame) =>
      Table.Root(
        frame,
        { id: "runs", columns, rows, onValueChange: (value) => picked.push(value) },
        (root) => Table.Content(root, frame.rect),
      ),
  })
  assert.deepEqual(app.screen(), [
    "Name        Status    Took",
    "lint        passed      3s",
    "test-unit-… failed     41s",
  ])
  app.press("end")
  assert.deepEqual(app.screen().slice(1), ["test-unit-… failed     41s", "build       running"])
  app.press("enter")
  app.press("home")
  app.press("t")
  app.press(" ")
  assert.deepEqual(picked, ["c", "b"])
})

test("an agent picks a row by its value", () => {
  const app = createTestApp({
    columns: 30,
    rows: 4,
    view: (frame) =>
      Table.Root(frame, { id: "runs", columns, rows }, (root) => Table.Content(root, frame.rect)),
  })
  const agent = createAgent(app)
  assert.equal(agent.act({ steps: [{ ref: "runs", action: "select", args: ["b"] }] }).ok, true)
  const table = agent.snapshot().components[0]
  assert.equal(table?.state.value, "b")
  assert.equal(table?.items[1]?.label, "test-unit-and-integration · failed · 41s")
})

function highlightedApp(given: readonly TableRow[]) {
  const seen: string[] = []
  const app = createTestApp({
    columns: 16,
    rows: 4,
    view: (frame) =>
      Table.Root(
        frame,
        {
          id: "runs",
          columns: [{ label: "Name" }],
          rows: given,
          onHighlight: (value) => seen.push(value),
        },
        (root) => Table.Content(root, frame.rect),
      ),
  })
  return { app, seen }
}

test("typeahead matches a row's first cell, and its value when it has none", () => {
  const runs: TableRow[] = [
    { value: "run-a", cells: ["lint"] },
    { value: "deploy-me", cells: [] },
    { value: "run-c", cells: ["build"] },
  ]
  const byCell = highlightedApp(runs)
  byCell.app.press("l")
  assert.deepEqual(byCell.seen, ["run-a"])
  const byValue = highlightedApp(runs)
  byValue.app.press("d")
  assert.deepEqual(byValue.seen, ["deploy-me"])
})

test("a table finds the highlight again after its rows move in place", () => {
  const runs: TableRow[] = [
    { value: "a", cells: ["alpha"] },
    { value: "b", cells: ["bravo"] },
    { value: "c", cells: ["charlie"] },
    { value: "d", cells: ["delta"] },
  ]
  const { app, seen } = highlightedApp(runs)
  app.press("down")
  app.press("down")
  assert.equal(seen.at(-1), "c")
  const moved = runs[1]
  runs[1] = runs[2]
  runs[2] = moved
  app.frame.redraw()
  app.settle()
  assert.deepEqual(app.screen(), ["Name", "alpha", "charlie", "bravo"])
  assert.equal(app.cell(1, 2).inverse, true)
  app.press("down")
  assert.equal(seen.at(-1), "b")
})

test("a table's selection reads rows changed in place", () => {
  const runs: TableRow[] = [
    { value: "a", cells: ["alpha"] },
    { value: "b", cells: ["bravo"] },
    { value: "c", cells: ["charlie"] },
    { value: "d", cells: ["delta"] },
  ]
  const changes: (readonly string[])[] = []
  const app = createTestApp({
    columns: 16,
    rows: 4,
    view: (frame) =>
      Table.Root(
        frame,
        {
          id: "runs",
          columns: [{ label: "Name" }],
          rows: runs,
          selectionMode: "multiple",
          onSelectedValuesChange: (values) => changes.push(values),
        },
        (root) => Table.Content(root, frame.rect),
      ),
  })
  app.press("down")
  app.press("space")
  assert.deepEqual(changes.at(-1), ["b"])
  runs[2] = { value: "renamed", cells: ["renamed"] }
  app.frame.redraw()
  app.settle()
  app.press("shift+down")
  assert.deepEqual(changes.at(-1), ["b", "renamed"])
})

test("a large table moves from its last row without walking it", () => {
  const runs: TableRow[] = Array.from({ length: 10000 }, (_, index) => ({
    value: `row-${index}`,
    cells: [`Row ${index}`],
  }))
  const { app, seen } = highlightedApp(runs)
  app.press("end")
  assert.equal(seen.at(-1), "row-9999")
  assert.deepEqual(app.screen(), ["Name", "Row 9997", "Row 9998", "Row 9999"])
  assert.equal(app.cell(1, 3).inverse, true)
  app.press("up")
  assert.equal(seen.at(-1), "row-9998")
  app.press("down")
  assert.equal(seen.at(-1), "row-9999")
  app.press("down")
  assert.equal(seen.at(-1), "row-0")
  assert.deepEqual(app.screen(), ["Name", "Row 0", "Row 1", "Row 2"])
})

/** Rows that count every read of their value. */
function countedRows(count: number) {
  const reads = { value: 0 }
  const counted: TableRow[] = Array.from({ length: count }, (_, index) => ({
    get value() {
      reads.value++
      return `row-${index}`
    },
    cells: [`Row ${index}`],
  }))
  return { counted, reads }
}

test("a large table finds its rows without scanning them", () => {
  const { counted, reads } = countedRows(10000)
  const app = createTestApp({
    columns: 16,
    rows: 4,
    view: (frame) =>
      Table.Root(frame, { id: "runs", columns: [{ label: "Name" }], rows: counted }, (root) =>
        Table.Content(root, frame.rect),
      ),
  })
  app.press("end")
  assert.deepEqual(app.screen(), ["Name", "Row 9997", "Row 9998", "Row 9999"])
  reads.value = 0
  app.frame.redraw()
  app.settle()
  assert.ok(reads.value < 40, `${reads.value} value reads for a frame`)
  reads.value = 0
  app.press("up")
  assert.ok(reads.value < 40, `${reads.value} value reads for a key`)
  assert.equal(app.cell(1, 2).inverse, true)
  assert.equal(app.cell(1, 3).inverse, false)
})

test("a rejected highlight keeps the row it shows found without a scan", () => {
  const { counted, reads } = countedRows(10000)
  const app = createTestApp({
    columns: 16,
    rows: 4,
    view: (frame) =>
      Table.Root(
        frame,
        { id: "runs", columns: [{ label: "Name" }], rows: counted, highlighted: "row-5000" },
        (root) => Table.Content(root, frame.rect),
      ),
  })
  assert.deepEqual(app.screen(), ["Name", "Row 4998", "Row 4999", "Row 5000"])
  assert.equal(app.cell(1, 3).inverse, true)
  reads.value = 0
  app.press("down")
  app.press("down")
  assert.ok(reads.value < 40, `${reads.value} value reads for rejected keys`)
  assert.deepEqual(app.screen(), ["Name", "Row 4998", "Row 4999", "Row 5000"])
})
