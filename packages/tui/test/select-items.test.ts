import assert from "node:assert/strict"
import { test } from "node:test"
import { createTestApp, Select } from "../src/index.ts"

interface Item {
  value: string
  label: string
}

// An items array with an index that holds no item, as a list an app is still filling leaves
// behind: the entry there is missing, so the keys have nothing to land on.
function withHole(entries: readonly (Item | undefined)[]): readonly Item[] {
  const items: (Item | undefined)[] = Array.from({ length: entries.length })
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]
    if (entry !== undefined) {
      items[index] = entry
    } else {
      delete items[index]
    }
  }
  return items as readonly Item[]
}

test("a select moves past a hole in its items, and chooses the item after it", () => {
  const items = withHole([
    { value: "apple", label: "Apple" },
    undefined,
    { value: "cherry", label: "Cherry" },
  ])
  const changes: string[] = []
  const highlights: string[] = []
  const app = createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) =>
      Select.Root(
        frame,
        {
          id: "fruit",
          items,
          defaultValue: "apple",
          defaultOpen: true,
          onValueChange: (value) => changes.push(value),
          onHighlight: (value) => highlights.push(value),
        },
        (root) => Select.Content(root, frame.rect),
      ),
  })
  assert.deepEqual(app.screen(), ["Apple ▴", "✓ Apple", "", "  Cherry"])
  app.press("down")
  assert.deepEqual(highlights, ["cherry"], "a hole is no item, so Down moves past it")
  app.press("enter")
  assert.deepEqual(changes, ["cherry"], "Enter chooses the item the keys moved to")
  assert.deepEqual(app.screen(), ["Cherry ▾", "", "", ""])
})

test("Home and End stop on an item, not on a hole at either end", () => {
  const highlights: string[] = []
  const app = createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) =>
      Select.Root(
        frame,
        {
          id: "fruit",
          items: withHole([
            { value: "apple", label: "Apple" },
            { value: "banana", label: "Banana" },
            undefined,
          ]),
          defaultValue: "apple",
          defaultOpen: true,
          onHighlight: (value) => highlights.push(value),
        },
        (root) => Select.Content(root, frame.rect),
      ),
  })
  app.press("end")
  assert.deepEqual(highlights, ["banana"], "End stops at the last item, not the hole after it")
})

test("the keys read a hole before the current item without throwing", () => {
  const highlights: string[] = []
  const app = createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) =>
      Select.Root(
        frame,
        {
          id: "fruit",
          items: withHole([
            undefined,
            { value: "banana", label: "Banana" },
            { value: "cherry", label: "Cherry" },
          ]),
          defaultValue: "cherry",
          defaultOpen: true,
          onHighlight: (value) => highlights.push(value),
        },
        (root) => Select.Content(root, frame.rect),
      ),
  })
  app.press("down")
  assert.deepEqual(highlights, ["banana"], "Down wraps to the item after the hole")
  app.press("home")
  assert.deepEqual(highlights, ["banana", "banana"], "Home stops at the first item, not the hole")
})
