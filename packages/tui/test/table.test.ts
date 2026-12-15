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

test("typeahead reads each row's label once, so a miss on a large table stays quick", () => {
  const many: TableRow[] = []
  for (let index = 0; index < 20000; index++) {
    many.push({ value: `r${index}`, cells: [`Row ${index}`, "x"] })
  }
  const app = createTestApp({
    columns: 20,
    rows: 5,
    view: (frame) =>
      Table.Root(frame, { id: "many", columns: [{ label: "Name" }], rows: many }, (root) =>
        Table.Content(root, frame.rect),
      ),
  })
  const started = Date.now()
  app.press("z")
  const took = Date.now() - started
  assert.ok(took < 400, `a typed letter with no match took ${took}ms`)
})

test("Shift with a typed letter moves the highlight without extending the selection", () => {
  const picked: string[][] = []
  const app = createTestApp({
    columns: 30,
    rows: 4,
    view: (frame) =>
      Table.Root(
        frame,
        {
          id: "runs",
          columns,
          rows,
          selectionMode: "multiple",
          onSelectedValuesChange: (values) => picked.push([...values]),
        },
        (root) => Table.Content(root, frame.rect),
      ),
  })
  app.press("enter")
  assert.deepEqual(picked, [["a"]])
  app.press("shift+b")
  assert.deepEqual(picked, [["a"]], "typed letters only move the highlight")
})

test("rows added or removed in place are reached by the keys", () => {
  const live: TableRow[] = [
    { value: "a", cells: ["Alpha"] },
    { value: "b", cells: ["Bravo"] },
  ]
  const highlighted: string[] = []
  const app = createTestApp({
    columns: 20,
    rows: 3,
    view: (frame) =>
      Table.Root(
        frame,
        {
          id: "live",
          columns: [{ label: "Name" }],
          rows: live,
          onHighlight: (value) => highlighted.push(value),
        },
        (root) => Table.Content(root, frame.rect),
      ),
  })
  live.push({ value: "c", cells: ["Charlie"] })
  app.press("end")
  assert.equal(highlighted.at(-1), "c", "a row added in place is reached")
  live.splice(1, 1)
  app.press("home")
  app.press("end")
  assert.equal(highlighted.at(-1), "c", "a row removed in place is gone")
  live.pop()
  app.press("home")
  app.press("end")
  assert.equal(highlighted.at(-1), "a")
})

test("Shift with Ctrl+N extends the selection, because it is still a navigation key", () => {
  const picked: string[][] = []
  const app = createTestApp({
    columns: 30,
    rows: 4,
    view: (frame) =>
      Table.Root(
        frame,
        {
          id: "runs",
          columns,
          rows,
          selectionMode: "multiple",
          onSelectedValuesChange: (values) => picked.push([...values]),
        },
        (root) => Table.Content(root, frame.rect),
      ),
  })
  app.press("enter")
  assert.deepEqual(picked, [["a"]])
  app.press("ctrl+shift+n")
  assert.deepEqual(picked, [["a"], ["a", "b"]], "Ctrl+N moves down, and Shift extends")
  app.press("ctrl+shift+p")
  assert.deepEqual(picked, [["a"], ["a", "b"], ["a"]], "Ctrl+P moves back up, shrinking it")
})
