import assert from "node:assert/strict"
import { test } from "node:test"
import { createTestApp, Slider } from "../src/index.ts"

test("a slider cuts its value to the room its label leaves", () => {
  const app = createTestApp({
    columns: 6,
    rows: 1,
    view: (frame) =>
      Slider.Root(
        frame,
        { id: "percent", label: "Vol", defaultValue: 100, format: (value) => `${value}%` },
        (root) => Slider.Content(root, { x: 0, y: 0, columns: 6, rows: 1 }),
      ),
  })
  assert.deepEqual(app.screen(), ["Vol 1…"])
})

test("a slider value wider than its rect shows its own digits, not the tail", () => {
  const app = createTestApp({
    columns: 3,
    rows: 1,
    view: (frame) =>
      Slider.Root(
        frame,
        {
          id: "percent",
          defaultValue: 100,
          spacing: { gap: 0 },
          format: (value) => `${value}%`,
        },
        (root) => Slider.Content(root, { x: 0, y: 0, columns: 3, rows: 1 }),
      ),
  })
  assert.deepEqual(app.screen(), ["10…"])
})
