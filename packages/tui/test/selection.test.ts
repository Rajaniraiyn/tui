import assert from "node:assert/strict"
import { test } from "node:test"
import { createAgent } from "../src/agent/agent.ts"
import {
  createSelection,
  createTestApp,
  Input,
  Listbox,
  split,
  Table,
  type TableRow,
} from "../src/index.ts"

const fruits = [
  { value: "apple", label: "Apple" },
  { value: "banana", label: "Banana" },
  { value: "blueberry", label: "Blueberry" },
  { value: "cherry", label: "Cherry" },
]

const rows: TableRow[] = [
  { value: "a", cells: ["lint"] },
  { value: "b", cells: ["test"] },
  { value: "c", cells: ["build"] },
  { value: "d", cells: ["deploy"] },
  { value: "e", cells: ["notify"] },
]

/** An SGR mouse report: a button's code, at a cell from 0, pressed and let go. */
const click = (x: number, y: number, code = 0) =>
  `\x1b[<${code};${x + 1};${y + 1}M\x1b[<${code};${x + 1};${y + 1}m`

function selectionOf(
  values: readonly string[],
  selectable?: (value: string) => boolean,
  initial: readonly string[] = [],
) {
  let selected = initial
  const selection = createSelection({
    mode: () => "multiple",
    values: () => values,
    selected: () => selected,
    has: (value) => selected.includes(value),
    set: (next) => {
      selected = next
      return true
    },
    current: () => values[0] ?? "",
    selectable,
  })
  return { selection, selected: () => selected }
}

function multipleListbox(callback: (values: readonly string[]) => void) {
  return createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) =>
      Listbox.Root(
        frame,
        {
          id: "fruits",
          items: fruits,
          selectionMode: "multiple",
          onSelectedValuesChange: callback,
        },
        (root) => Listbox.Content(root, frame.rect),
      ),
  })
}

test("createSelection keeps the values outside a range and shrinks the range", () => {
  const values = ["a", "b", "c", "d", "e"]
  let selected: readonly string[] = []
  let highlight = "a"
  let reason = ""
  const selection = createSelection({
    mode: () => "multiple",
    values: () => values,
    selected: () => selected,
    has: (value) => selected.includes(value),
    set: (next, why) => {
      selected = next
      reason = why
      return true
    },
    current: () => highlight,
  })
  assert.equal(selection.selectOnly("c", null), true)
  assert.deepEqual(selected, ["c"])
  assert.equal(reason, "imperative")
  highlight = "e"
  selection.extendTo("e", null)
  assert.deepEqual(selected, ["c", "d", "e"])
  highlight = "d"
  selection.extendTo("d", null)
  assert.deepEqual(selected, ["c", "d"])
  selection.toggle("a", null)
  highlight = "b"
  selection.extendTo("b", null)
  assert.deepEqual(selected, ["a", "b", "c", "d"])
})

test("createSelection skips values it cannot select", () => {
  const values = ["a", "b", "c", "d", "e"]
  const { selection, selected } = selectionOf(values, (value) => value !== "c" && value !== "e")
  assert.equal(selection.selectOnly("c", null), false)
  assert.equal(selection.toggle("e", null), false)
  assert.deepEqual(selected(), [])
  assert.equal(selection.selectOnly("b", null), true)
  assert.equal(selection.pick("c", null), false)
  assert.deepEqual(selected(), ["b"])
  assert.equal(selection.extendTo("e", null), false)
  selection.extendTo("d", null)
  assert.deepEqual(selected(), ["b", "d"])
})

test("createSelection keeps a selected value outside a range that it cannot select", () => {
  const values = ["a", "b", "c", "d"]
  const { selection, selected } = selectionOf(values, (value) => value !== "c", ["a", "c"])
  selection.toggle("b", null)
  assert.deepEqual(selected(), ["a", "b", "c"])
  selection.extendTo("d", null)
  assert.deepEqual(selected(), ["a", "b", "c", "d"])
})

test("createSelection draws a repeated value once for each time the values hold it", () => {
  const values = ["a", "b", "c", "b"]
  const { selection, selected } = selectionOf(values)
  selection.extendTo("b", null)
  assert.deepEqual(selected(), ["a", "b", "b"])
  selection.toggle("c", null)
  assert.deepEqual(selected(), ["a", "b", "c", "b"])
})

test("createSelection reads the values once when a range has no anchor", () => {
  const values = ["a", "b", "c"]
  let selected: readonly string[] = []
  let calls = 0
  const selection = createSelection({
    mode: () => "multiple",
    values: () => {
      calls++
      return values
    },
    selected: () => selected,
    set: (next) => {
      selected = next
      return true
    },
    current: () => "gone",
  })
  assert.equal(selection.extendTo("c", null), true)
  assert.deepEqual(selected, ["c"])
  assert.equal(calls, 1)
  calls = 0
  assert.equal(selection.extendTo("missing", null), true)
  assert.deepEqual(selected, [])
  assert.equal(calls, 1)
})

test("createSelection keeps the values an owner adds to its selection in place", () => {
  const values = ["a", "b", "c", "d"]
  let selected: readonly string[] = []
  const selection = createSelection({
    mode: () => "multiple",
    values: () => values,
    selected: () => selected,
    set: (next) => {
      selected = next
      return true
    },
    current: () => "a",
  })
  selection.extendTo("b", null)
  assert.deepEqual(selected, ["a", "b"])
  const held = selected as string[]
  held.splice(1, 1, "d")
  assert.deepEqual(selected, ["a", "d"])
  selection.extendTo("c", null)
  assert.deepEqual(selected, ["a", "b", "c", "d"])
})

test("createSelection shrinks a range whose extension the owner accepted but never echoed", () => {
  const values = ["a", "b", "c", "d", "e"]
  let selected: readonly string[] = []
  let echo = true
  const emitted: (readonly string[])[] = []
  const selection = createSelection({
    mode: () => "multiple",
    values: () => values,
    selected: () => selected,
    set: (next) => {
      emitted.push(next)
      if (echo) {
        selected = next
      }
      return true
    },
    current: () => "a",
  })
  selection.extendTo("c", null)
  assert.deepEqual(selected, ["a", "b", "c"])
  echo = false
  selection.extendTo("d", null)
  assert.deepEqual(selected, ["a", "b", "c"])
  assert.deepEqual(emitted.at(-1), ["a", "b", "c", "d"])
  selection.extendTo("b", null)
  assert.deepEqual(emitted.at(-1), ["a", "b"])
  selected = ["e"]
  selection.extendTo("d", null)
  assert.deepEqual(emitted.at(-1), ["a", "b", "c", "d", "e"])
})

test("createSelection keeps the owner's values when a toggle and a pick go unread", () => {
  const values = ["a", "b", "c", "d", "e"]
  let selected: readonly string[] = []
  let echo = true
  const emitted: (readonly string[])[] = []
  const selection = createSelection({
    mode: () => "multiple",
    values: () => values,
    selected: () => selected,
    set: (next) => {
      emitted.push(next)
      if (echo) {
        selected = next
      }
      return true
    },
    current: () => "a",
  })
  selection.extendTo("c", null)
  assert.deepEqual(selected, ["a", "b", "c"])
  echo = false
  selection.toggle("e", null)
  selection.selectOnly("d", null)
  assert.deepEqual(selected, ["a", "b", "c"])
  selection.extendTo("e", null)
  assert.deepEqual(emitted.at(-1), ["a", "b", "c", "d", "e"])
})

test("createSelection forgets a stale echo once a range adopts the owner's values", () => {
  const values = ["a", "b", "c", "d", "e"]
  let selected: readonly string[] = []
  let echo = true
  const emitted: (readonly string[])[] = []
  const selection = createSelection({
    mode: () => "multiple",
    values: () => values,
    selected: () => selected,
    set: (next) => {
      emitted.push(next)
      if (echo) {
        selected = next
      }
      return true
    },
    current: () => "a",
  })
  selection.extendTo("c", null)
  echo = false
  selection.extendTo("d", null)
  selected = ["e"]
  selection.extendTo("b", null)
  assert.deepEqual(emitted.at(-1), ["a", "b", "e"])
  selected = ["a", "b", "c"]
  selection.extendTo("b", null)
  assert.deepEqual(emitted.at(-1), ["a", "b", "c"])
})

test("createSelection keeps its record of a selection the owner edits while taking it", () => {
  const values = ["a", "b", "c", "d"]
  let selected: readonly string[] = []
  let edit = true
  const selection = createSelection({
    mode: () => "multiple",
    values: () => values,
    selected: () => selected,
    set: (next) => {
      selected = next
      if (edit) {
        edit = false
        const handed = next as string[]
        handed.splice(1, 1, "d")
      }
      return true
    },
    current: () => "a",
  })
  selection.extendTo("b", null)
  assert.deepEqual(selected, ["a", "d"])
  selection.extendTo("c", null)
  assert.deepEqual(selected, ["a", "b", "c", "d"])
})

test("createSelection shrinks a range whose owner echoes its values in another order", () => {
  const values = ["c", "a", "e", "b", "d"]
  let selected: readonly string[] = []
  let sorted = false
  const emitted: (readonly string[])[] = []
  const selection = createSelection({
    mode: () => "multiple",
    values: () => values,
    selected: () => selected,
    set: (next) => {
      emitted.push(next)
      selected = sorted ? next.toSorted() : next.toReversed()
      return true
    },
    current: () => "c",
  })
  selection.extendTo("a", null)
  assert.deepEqual(emitted.at(-1), ["c", "a"])
  selection.extendTo("e", null)
  assert.deepEqual(emitted.at(-1), ["c", "a", "e"])
  selection.extendTo("a", null)
  assert.deepEqual(emitted.at(-1), ["c", "a"])
  sorted = true
  selection.extendTo("b", null)
  assert.deepEqual(emitted.at(-1), ["c", "a", "e", "b"])
  selection.extendTo("a", null)
  assert.deepEqual(emitted.at(-1), ["c", "a"])
  assert.deepEqual(selected, ["a", "c"])
})

test("createSelection treats an owner that changes the set as an external update", () => {
  const values = ["a", "b", "c", "d", "e"]
  let selected: readonly string[] = []
  const emitted: (readonly string[])[] = []
  const selection = createSelection({
    mode: () => "multiple",
    values: () => values,
    selected: () => selected,
    set: (next) => {
      emitted.push(next)
      selected = next.toReversed()
      return true
    },
    current: () => "a",
  })
  selection.extendTo("b", null)
  assert.deepEqual(emitted.at(-1), ["a", "b"])
  selected = ["e"]
  selection.extendTo("c", null)
  assert.deepEqual(emitted.at(-1), ["a", "b", "c", "e"])
  selected = ["a", "b", "d", "e"]
  selection.extendTo("c", null)
  assert.deepEqual(emitted.at(-1), ["a", "b", "c", "d", "e"])
})

test("createSelection tells an owner's repeated values apart from its own selection", () => {
  const values = ["a", "b", "c", "b"]
  let selected: readonly string[] = []
  const emitted: (readonly string[])[] = []
  const selection = createSelection({
    mode: () => "multiple",
    values: () => values,
    selected: () => selected,
    set: (next) => {
      emitted.push(next)
      selected = next.toReversed()
      return true
    },
    current: () => "a",
  })
  selection.extendTo("b", null)
  assert.deepEqual(emitted.at(-1), ["a", "b", "b"])
  selected = ["a"]
  selection.extendTo("c", null)
  assert.deepEqual(emitted.at(-1), ["a", "b", "c", "b"])
  selected = ["a", "b", "c", "c"]
  selection.extendTo("a", null)
  assert.deepEqual(emitted.at(-1), ["a", "b", "c", "b"])
})

test("createSelection selects and toggles every selectable value", () => {
  const values = ["a", "b", "c", "d"]
  const { selection, selected } = selectionOf(values, (value) => value !== "b")
  assert.equal(selection.selectAll(null), true)
  assert.deepEqual(selected(), ["a", "c", "d"])
  assert.equal(selection.toggleAll(null), true)
  assert.deepEqual(selected(), [])
  assert.equal(selection.toggleAll(null), true)
  assert.deepEqual(selected(), ["a", "c", "d"])
})

test("createSelection selects all only in multiple mode", () => {
  let selected: readonly string[] = []
  const selection = createSelection({
    mode: () => "single",
    values: () => ["a", "b"],
    selected: () => selected,
    set: (next) => {
      selected = next
      return true
    },
    current: () => "a",
  })
  assert.equal(selection.selectAll(null), false)
  assert.equal(selection.toggleAll(null), false)
  assert.deepEqual(selected, [])
})

test("the first Shift range keeps a default selection outside it", () => {
  const changes: (readonly string[])[] = []
  const app = createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) =>
      Listbox.Root(
        frame,
        {
          id: "fruits",
          items: fruits,
          selectionMode: "multiple",
          defaultSelectedValues: ["apple", "cherry"],
          onSelectedValuesChange: (values) => changes.push(values),
        },
        (root) => Listbox.Content(root, frame.rect),
      ),
  })
  assert.equal(app.cell(1, 0).bold, true)
  assert.equal(app.cell(1, 3).bold, true)
  app.press("shift+down")
  assert.deepEqual(changes.at(-1), ["apple", "banana", "cherry"])
  assert.equal(app.cell(1, 1).bold, true)
  assert.equal(app.cell(1, 3).bold, true)
})

test("a multiple listbox toggles with Space and Ctrl+Space", () => {
  const changes: (readonly string[])[] = []
  const app = multipleListbox((values) => changes.push(values))
  assert.equal(app.cell(1, 0).bold, false)
  app.press("down")
  app.press("space")
  assert.deepEqual(changes.at(-1), ["banana"])
  assert.equal(app.cell(1, 1).bold, true)
  app.press("down")
  app.press("ctrl+space")
  assert.deepEqual(changes.at(-1), ["banana", "blueberry"])
  app.press("space")
  assert.deepEqual(changes.at(-1), ["banana"])
  assert.equal(app.cell(1, 2).bold, false)
})

test("a multiple listbox extends a range with Shift and shrinks it back", () => {
  const changes: (readonly string[])[] = []
  const app = multipleListbox((values) => changes.push(values))
  app.press("shift+down")
  assert.deepEqual(changes.at(-1), ["apple", "banana"])
  app.press("shift+down")
  assert.deepEqual(changes.at(-1), ["apple", "banana", "blueberry"])
  app.press("shift+up")
  assert.deepEqual(changes.at(-1), ["apple", "banana"])
  assert.equal(app.cell(1, 0).bold, true)
  assert.equal(app.cell(1, 2).bold, false)
  app.press("shift+end")
  assert.deepEqual(changes.at(-1), ["apple", "banana", "blueberry", "cherry"])
  app.press("shift+home")
  assert.deepEqual(changes.at(-1), ["apple"])
})

test("a multiple table toggles with Space and extends with Shift", () => {
  const changes: (readonly string[])[] = []
  const app = createTestApp({
    columns: 20,
    rows: 6,
    view: (frame) =>
      Table.Root(
        frame,
        {
          id: "runs",
          columns: [{ label: "Step" }],
          rows,
          selectionMode: "multiple",
          onSelectedValuesChange: (values) => changes.push(values),
        },
        (root) => Table.Content(root, frame.rect),
      ),
  })
  app.press("down")
  app.press("space")
  assert.deepEqual(changes.at(-1), ["b"])
  app.press("shift+down")
  assert.deepEqual(changes.at(-1), ["b", "c"])
  assert.equal(app.cell(1, 3).bold, true)
  app.press("ctrl+space")
  assert.deepEqual(changes.at(-1), ["b"])
  assert.equal(app.cell(1, 3).bold, false)
  app.press("enter")
  assert.deepEqual(changes.at(-1), ["b", "c"])
})

test("a multiple table toggles with Ctrl+click, extends with Shift+click, and replaces with a click", () => {
  const changes: (readonly string[])[] = []
  const app = createTestApp({
    mouse: true,
    columns: 20,
    rows: 6,
    view: (frame) =>
      Table.Root(
        frame,
        {
          id: "runs",
          columns: [{ label: "Step" }],
          rows,
          selectionMode: "multiple",
          onSelectedValuesChange: (values) => changes.push(values),
        },
        (root) => Table.Content(root, frame.rect),
      ),
  })
  app.input(click(2, 1))
  assert.deepEqual(changes.at(-1), ["a"])
  app.input(click(2, 3, 16))
  assert.deepEqual(changes.at(-1), ["a", "c"])
  app.input(click(2, 5, 4))
  assert.deepEqual(changes.at(-1), ["a", "c", "d", "e"])
  assert.equal(app.cell(1, 5).bold, true)
  app.input(click(2, 2))
  assert.deepEqual(changes.at(-1), ["b"])
  assert.equal(app.cell(1, 1).bold, false)
  assert.equal(app.cell(1, 2).bold, true)
})

test("a multiple listbox extends with Shift+click and toggles with Ctrl+click", () => {
  const changes: (readonly string[])[] = []
  const app = createTestApp({
    mouse: true,
    columns: 20,
    rows: 4,
    view: (frame) =>
      Listbox.Root(
        frame,
        {
          id: "fruits",
          items: fruits,
          selectionMode: "multiple",
          onSelectedValuesChange: (values) => changes.push(values),
        },
        (root) => Listbox.Content(root, frame.rect),
      ),
  })
  app.input(click(2, 1))
  assert.deepEqual(changes.at(-1), ["banana"])
  app.input(click(2, 3, 4))
  assert.deepEqual(changes.at(-1), ["banana", "blueberry", "cherry"])
  app.input(click(2, 0, 16))
  assert.deepEqual(changes.at(-1), ["apple", "banana", "blueberry", "cherry"])
  app.input(click(2, 3, 16))
  assert.deepEqual(changes.at(-1), ["apple", "banana", "blueberry"])
})

test("a multiple listbox starts from defaultSelectedValues and follows a controlled selection", () => {
  let selected: readonly string[] = ["cherry"]
  const changes: (readonly string[])[] = []
  const app = createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) =>
      Listbox.Root(
        frame,
        {
          id: "fruits",
          items: fruits,
          selectionMode: "multiple",
          selectedValues: selected,
          onSelectedValuesChange: (values) => changes.push(values),
        },
        (root) => Listbox.Content(root, frame.rect),
      ),
  })
  assert.equal(app.cell(1, 3).bold, true)
  app.press("home")
  app.press("space")
  assert.deepEqual(changes.at(-1), ["apple", "cherry"])
  // The owner has not changed the prop, so the old selection still draws.
  assert.equal(app.cell(1, 0).bold, false)
  assert.equal(app.cell(1, 3).bold, true)
  selected = ["apple"]
  app.frame.redraw()
  app.settle()
  assert.equal(app.cell(1, 0).bold, true)
  assert.equal(app.cell(1, 3).bold, false)
})

test("an uncontrolled selection starts from defaultSelectedValues and a change can be canceled", () => {
  let changes = 0
  const app = createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) =>
      Listbox.Root(
        frame,
        {
          id: "fruits",
          items: fruits,
          selectionMode: "multiple",
          defaultSelectedValues: ["banana", "blueberry"],
          onSelectedValuesChange: (values, details) => {
            changes++
            if (values.includes("cherry")) {
              details.cancel()
            }
          },
        },
        (root) => Listbox.Content(root, frame.rect),
      ),
  })
  assert.equal(app.cell(1, 1).bold, true)
  assert.equal(app.cell(1, 2).bold, true)
  app.press("end")
  app.press("space")
  assert.equal(changes, 1)
  assert.equal(app.cell(1, 3).bold, false)
  app.press("home")
  app.press("space")
  assert.deepEqual(app.cell(1, 0).bold, true)
})

test("a controlled selectedValues picks one value in single mode", () => {
  let selected: readonly string[] = ["banana"]
  const changes: (readonly string[])[] = []
  const app = createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) =>
      Listbox.Root(
        frame,
        {
          id: "fruits",
          items: fruits,
          selectedValues: selected,
          onSelectedValuesChange: (values) => changes.push(values),
        },
        (root) => Listbox.Content(root, frame.rect),
      ),
  })
  assert.equal(app.cell(1, 1).bold, true)
  app.press("down")
  app.press("down")
  app.press("space")
  assert.deepEqual(changes.at(-1), ["blueberry"])
  // The owner has not changed the prop, so the old value still draws.
  assert.equal(app.cell(1, 1).bold, true)
  assert.equal(app.cell(1, 2).bold, false)
  selected = ["blueberry"]
  app.frame.redraw()
  app.settle()
  assert.equal(app.cell(1, 2).bold, true)
})

test("automatic activation reports a controlled selectedValues in single mode", () => {
  let selected: readonly string[] = ["apple"]
  const changes: string[] = []
  const app = createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) =>
      Listbox.Root(
        frame,
        {
          id: "fruits",
          items: fruits,
          activation: "automatic",
          selectedValues: selected,
          onSelectedValuesChange: (values, details) => {
            changes.push(`${values.join(",")} ${details.reason}`)
            selected = values
          },
        },
        (root) => Listbox.Content(root, frame.rect),
      ),
  })
  assert.equal(app.cell(1, 0).bold, true)
  app.press("down")
  assert.deepEqual(changes, ["banana list-navigation"])
  assert.equal(app.cell(1, 0).bold, false)
  assert.equal(app.cell(1, 1).bold, true)
})

test("single mode keeps one value and ignores the new modifiers", () => {
  const picked: string[] = []
  const app = createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) =>
      Listbox.Root(
        frame,
        {
          id: "fruits",
          items: fruits,
          onValueChange: (value) => picked.push(value),
        },
        (root) => Listbox.Content(root, frame.rect),
      ),
  })
  app.press("down")
  app.press("shift+down")
  app.press("shift+down")
  app.press("space")
  assert.deepEqual(picked, ["cherry"])
  assert.equal(app.cell(1, 0).bold, false)
  assert.equal(app.cell(1, 3).bold, true)
})

test("a disabled list and table take no keys or clicks, and Tab skips them", () => {
  const changes: (readonly string[])[] = []
  const app = createTestApp({
    mouse: true,
    columns: 20,
    rows: 8,
    view: (frame) => {
      const [top, middle, bottom] = split(frame.rect, "rows", [3, 3, 2])
      Listbox.Root(
        frame,
        {
          id: "off-list",
          items: fruits,
          selectionMode: "multiple",
          disabled: true,
          onSelectedValuesChange: (values) => changes.push(values),
        },
        (root) => Listbox.Content(root, top),
      )
      Table.Root(
        frame,
        {
          id: "off-table",
          columns: [{ label: "Step" }],
          rows,
          selectionMode: "multiple",
          disabled: true,
        },
        (root) => Table.Content(root, middle),
      )
      Input.Root(frame, { id: "on" }, (root) => Input.Field(root, bottom))
    },
  })
  assert.equal(app.focused(), "on/field")
  app.press("tab")
  assert.equal(app.focused(), "on/field")
  assert.equal(app.cell(1, 0).dim, true)
  app.input(click(2, 0))
  app.press("space")
  assert.deepEqual(changes, [])
  const agent = createAgent(app)
  const list = agent.snapshot().components.find((component) => component.ref === "off-list")
  assert.equal(list?.state.disabled, true)
  assert.equal(
    agent.act({ steps: [{ ref: "off-list", action: "toggle", args: ["apple"] }] }).error,
    "off-list toggle: it is disabled",
  )
})

test("selection stays while the focus moves to another part and back", () => {
  const app = createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) => {
      const [list, field] = split(frame.rect, "rows", [3, 1])
      Listbox.Root(frame, { id: "fruits", items: fruits, selectionMode: "multiple" }, (root) =>
        Listbox.Content(root, list),
      )
      Input.Root(frame, { id: "name" }, (root) => Input.Field(root, field))
    },
  })
  assert.equal(app.focused(), "fruits/content")
  app.press("space")
  assert.equal(app.cell(1, 0).bold, true)
  app.press("tab")
  assert.equal(app.focused(), "name/field")
  app.press("tab")
  assert.equal(app.focused(), "fruits/content")
  assert.equal(app.cell(1, 0).bold, true)
})

test("a Shift range keeps the values a controlled owner set from outside", () => {
  let selected: readonly string[] = []
  const changes: (readonly string[])[] = []
  const app = createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) =>
      Listbox.Root(
        frame,
        {
          id: "fruits",
          items: fruits,
          selectionMode: "multiple",
          selectedValues: selected,
          onSelectedValuesChange: (values) => {
            selected = values
            changes.push(values)
          },
        },
        (root) => Listbox.Content(root, frame.rect),
      ),
  })
  app.press("down")
  app.press("space")
  assert.deepEqual(changes.at(-1), ["banana"])
  selected = ["cherry"]
  app.frame.redraw()
  app.settle()
  assert.equal(app.cell(1, 3).bold, true)
  app.press("shift+down")
  assert.deepEqual(changes.at(-1), ["banana", "blueberry", "cherry"])
  assert.equal(app.cell(1, 3).bold, true)
  app.press("shift+up")
  assert.deepEqual(changes.at(-1), ["banana", "cherry"])
  assert.equal(app.cell(1, 2).bold, false)
  assert.equal(app.cell(1, 3).bold, true)
})

/** A seeded run of numbers below `limit`, so a failing property replays the same steps. */
function sequence(seed: number) {
  let state = seed >>> 0
  return (limit: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state % limit
  }
}

/** The items a modeled selection draws, two of which it cannot select. */
const modeledValues = ["a", "b", "c", "d", "e", "f", "g", "h"]

function modeledSelectable(value: string) {
  return value !== "c" && value !== "h"
}

function sameValues(left: readonly string[] | null, right: readonly string[]) {
  return (
    left !== null &&
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  )
}

test("the selection operations match a model of the selection, step after step", () => {
  const values = modeledValues
  const selectable = modeledSelectable
  const every = values.filter(selectable)
  const drawn = (given: readonly string[]) => values.filter((value) => given.includes(value))
  const same = sameValues
  let highlight = "a"
  let selected: readonly string[] = []
  let canceled = false
  const selection = createSelection({
    mode: () => "multiple",
    values: () => values,
    selected: () => selected,
    set: (next) => {
      if (canceled) {
        return false
      }
      selected = next
      return true
    },
    current: () => highlight,
    selectable,
  })
  const model = {
    selected: [] as readonly string[],
    anchor: "",
    base: [] as readonly string[],
    last: null as readonly string[] | null,
    before: [] as readonly string[],
    interval: [] as readonly string[],
  }
  function settle(next: readonly string[]) {
    model.selected = next
    model.last = next
  }
  function modelSelectOnly(value: string) {
    model.anchor = value
    model.base = [value]
    settle([value])
  }
  function modelToggle(value: string) {
    const next = model.selected.includes(value)
      ? drawn(model.selected.filter((candidate) => candidate !== value))
      : drawn([...model.selected, value])
    model.anchor = value
    model.base = next
    settle(next)
  }
  function modelExtend(value: string) {
    const from = model.anchor || highlight || value
    const start = values.indexOf(from)
    const end = values.indexOf(value)
    const before =
      model.anchor !== "" && same(model.last, model.selected) ? model.base : model.selected
    model.before = before
    model.interval = values.slice(Math.min(start, end), Math.max(start, end) + 1).filter(selectable)
    model.anchor = from
    model.base = drawn(before)
    settle(drawn([...before, ...model.interval]))
  }
  function modelSelectAll() {
    model.anchor = ""
    model.base = every
    settle(every)
  }
  function modelToggleAll() {
    if (every.every((value) => model.selected.includes(value))) {
      model.anchor = ""
      model.base = []
      settle([])
      return
    }
    modelSelectAll()
  }
  function modelClear() {
    model.anchor = ""
    model.base = []
    settle([])
  }
  const pick = sequence(20261213)
  const moves = [
    "move",
    "move",
    "selectOnly",
    "toggle",
    "toggle",
    "extend",
    "extend",
    "extend",
    "selectAll",
    "toggleAll",
    "clear",
    "external",
  ]
  let outside: readonly string[] = []
  for (let step = 0; step < 500; step++) {
    const move = moves[pick(moves.length)]
    const value = values[pick(values.length)]
    const prior = [...selected]
    canceled = pick(4) === 0
    if (move === "move") {
      highlight = value
      continue
    }
    if (move === "external") {
      outside = drawn(values.filter(() => pick(3) === 0))
      selected = outside
      model.selected = outside
      continue
    }
    const takesValue = move === "selectOnly" || move === "toggle" || move === "extend"
    const applied = !canceled && (takesValue ? selectable(value) : true)
    if (applied) {
      if (move === "selectOnly") {
        modelSelectOnly(value)
      } else if (move === "selectAll") {
        modelSelectAll()
      } else if (move === "toggleAll") {
        modelToggleAll()
      } else if (move === "clear") {
        modelClear()
      } else if (move === "toggle") {
        modelToggle(value)
      } else {
        modelExtend(value)
      }
    }
    const changed =
      move === "selectOnly"
        ? selection.selectOnly(value, null)
        : move === "selectAll"
          ? selection.selectAll(null)
          : move === "toggleAll"
            ? selection.toggleAll(null)
            : move === "clear"
              ? selection.clear(null)
              : move === "toggle"
                ? selection.toggle(value, null)
                : selection.extendTo(value, null)
    assert.equal(changed, applied, `${move} ${value} at step ${step}`)
    if (changed && move === "toggle") {
      canceled = false
      assert.equal(selection.toggle(value, null), true)
      modelToggle(value)
      assert.deepEqual(selected, prior, `toggle twice ${value} at step ${step}`)
    }
    assert.deepEqual(selected, drawn(selected), `${move} ${value} at step ${step}`)
    assert.deepEqual(selected, model.selected, `${move} ${value} at step ${step}`)
    if (!applied) {
      assert.deepEqual(selected, prior, `canceled ${move} ${value} at step ${step}`)
    }
    if (move === "extend" && applied) {
      assert.deepEqual(
        selected,
        drawn([...model.before, ...model.interval]),
        `range ${value} at step ${step}`,
      )
      for (const edited of outside) {
        assert.equal(selected.includes(edited), true, `kept ${edited} at step ${step}`)
      }
    }
    if (move === "selectAll" && applied) {
      assert.deepEqual(selected, every, `select all at step ${step}`)
    }
    outside = []
  }
})
test("an agent reads selectedValues and toggles rows", () => {
  const app = createTestApp({
    columns: 20,
    rows: 6,
    view: (frame) =>
      Table.Root(
        frame,
        { id: "runs", columns: [{ label: "Step" }], rows, selectionMode: "multiple" },
        (root) => Table.Content(root, frame.rect),
      ),
  })
  const agent = createAgent(app)
  const table = agent.snapshot().components[0]
  assert.equal(table?.state.selectionMode, "multiple")
  assert.deepEqual(table?.state.selectedValues, [])
  assert.deepEqual(table?.actions, ["select", "toggle", "highlight"])
  assert.equal(agent.act({ steps: [{ ref: "runs", action: "toggle", args: ["b"] }] }).ok, true)
  assert.deepEqual(agent.snapshot().components[0]?.state.selectedValues, ["b"])
  assert.equal(agent.act({ steps: [{ ref: "runs", action: "toggle", args: ["d"] }] }).ok, true)
  assert.deepEqual(agent.snapshot().components[0]?.state.selectedValues, ["b", "d"])
  assert.equal(agent.act({ steps: [{ ref: "runs", action: "select", args: ["a"] }] }).ok, true)
  assert.deepEqual(agent.snapshot().components[0]?.state.selectedValues, ["a"])
  assert.equal(agent.act({ steps: [{ ref: "runs", action: "toggle", args: ["a"] }] }).ok, true)
  assert.deepEqual(agent.snapshot().components[0]?.state.selectedValues, [])
})
