import assert from "node:assert/strict"
import { test } from "node:test"
import { createAgent } from "../src/agent/agent.ts"
import { createTestApp, Form, Input, ScrollArea, text, Textarea } from "../src/index.ts"
import type { AppOptions, Frame, InputProps } from "../src/index.ts"

const press = (x: number, y = 0) => `\x1b[<0;${x + 1};${y + 1}M`
const drag = (x: number, y = 0) => `\x1b[<32;${x + 1};${y + 1}M`
const release = (x: number, y = 0) => `\x1b[<0;${x + 1};${y + 1}m`
const copy = "\x1b[99;9u"
const cluster = "\u{1f469}\u200d\u{1f4bb}"

function mount(
  columns: number,
  rows: number,
  view: AppOptions["view"],
  mouse: AppOptions["mouse"] = true,
) {
  const unhandled: string[] = []
  const app = createTestApp({
    columns,
    rows,
    view,
    mouse,
    keys: (key) => {
      unhandled.push(key.ctrl && key.text ? `ctrl+${key.text}` : key.name)
      return true
    },
  })
  return {
    ...app,
    unhandled,
    keys: (...shortcuts: string[]) => shortcuts.forEach(app.press),
    redraw() {
      app.frame.redraw()
      app.settle()
    },
    highlighted(y = 0) {
      const cells = Array.from({ length: app.frame.rect.columns }, (_, x) => x)
      return cells.filter((x) => app.cell(x, y).bg === 8)
    },
    copySelection() {
      const count = app.copied().length
      app.press("ctrl+insert")
      return app.copied()[count] ?? ""
    },
  }
}

const input = (frame: Frame, props: InputProps, rect = frame.rect) =>
  Input.Root(frame, props, (root) => Input.Field(root, rect))

const area = (frame: Frame, props: InputProps, rect = frame.rect) =>
  Textarea.Root(frame, props, (root) => Textarea.Field(root, rect))

const textarea = (columns: number, rows: number, value: string, props: InputProps = {}) =>
  mount(columns, rows, (f) => area(f, { selectable: true, defaultValue: value, ...props }))

function pane(columns: number, lines: string[]) {
  const props = { lines, selectable: true }
  return mount(columns, 2, (f) =>
    ScrollArea.Root(f, props, (root) => ScrollArea.Viewport(root, f.rect)),
  )
}

test("selection is opt-in per field and never intercepts Ctrl+C", () => {
  const first = { defaultValue: "first", selectable: true }
  const app = mount(14, 2, (f) => {
    input(f, first, { ...f.rect, rows: 1 })
    input(f, { id: "two", defaultValue: "other" }, { ...f.rect, y: 1, rows: 1 })
  })
  app.input("\x1b[1;2D\x1b[1;2D\x03" + copy)
  assert.deepEqual(app.copied(), ["st"])
  assert.deepEqual(app.highlighted(), [3, 4])
  first.selectable = false
  app.redraw()
  assert.deepEqual(app.highlighted(), [])
  app.keys("ctrl+insert", "X", "tab", "shift+left", "ctrl+insert", "Y")
  assert.deepEqual(app.screen(), ["firXst", "otheYr"])
  assert.deepEqual(app.unhandled, ["ctrl+c", "insert", "insert"])
})

test("a canceled deletion keeps the range, a limited paste keeps the suffix", () => {
  const changes: string[] = []
  const props: InputProps = {
    defaultValue: "a界e\u0301b",
    selectable: true,
    maxLength: 5,
    style: { fg: 2, bold: true },
    theme: { selection: { bg: 4 } },
    onValueChange: (next, details) => {
      changes.push(next)
      if (next === "ab") {
        details.cancel()
      }
    },
  }
  const app = mount(12, 1, (f) => input(f, props))
  app.keys("left", "shift+left", "shift+left")
  for (const x of [1, 2, 3]) {
    const { fg, bg, bold } = app.cell(x, 0)
    assert.deepEqual({ fg, bg, bold }, { fg: 2, bg: 4, bold: true })
  }
  assert.notEqual(app.cell(4, 0).bg, 4)
  app.press("backspace")
  assert.equal(app.copySelection(), "界e\u0301")
  app.input("\x1b[200~X\nYZ\x1b[201~")
  assert.deepEqual(changes, ["ab", "aX Yb"])
})

test("wrapped selection keeps only real newlines across a resize", () => {
  const app = textarea(6, 3, "hello world\nend")
  app.keys("shift+up", "shift+up")
  assert.deepEqual(app.highlighted(0), [3, 4, 5])
  assert.deepEqual(app.highlighted(1), [0, 1, 2, 3, 4, 5])
  app.resize(14, 2)
  assert.equal(app.copySelection(), "lo world\nend")
  app.keys("shift+right", "delete")
  assert.deepEqual(app.screen(), ["hell", ""])
})

test("drag focuses a scrolled textarea and Shift-click extends across the wrap", () => {
  const props = { id: "note", defaultValue: "hidden\nhello world", selectable: true }
  const app = mount(5, 3, (f) => {
    input(f, { id: "top", defaultValue: "top" }, { ...f.rect, rows: 1 })
    area(f, props, { ...f.rect, y: 1, rows: 2 })
  })
  assert.equal(app.focused(), "top/field")
  app.input(press(1, 1))
  const drawn = app.frame.generation
  app.input(drag(3, 1) + drag(1, 2) + drag(3, 2))
  assert.equal(app.frame.generation - drawn, 1)
  app.input(release(3, 2))
  assert.equal(app.focused(), "note/field")
  app.input(copy + "\x1b[<4;2;3M\x1b[<4;2;3m" + copy)
  assert.deepEqual(app.copied(), ["ello wor", "ello w"])
})

test("a reverse drag in a scrolled pane excludes the scrollbar", () => {
  const props = { lines: ["hidden", "a界b", "second", "last"], selectable: true, defaultOffset: 1 }
  const rect = { x: 2, y: 1, columns: 8, rows: 2 }
  const app = mount(12, 4, (f) =>
    ScrollArea.Root(f, props, (root) => ScrollArea.Viewport(root, rect)),
  )
  app.input(press(9, 1) + drag(9, 2) + release(9, 2) + copy)
  assert.deepEqual(app.copied(), [])
  app.input(press(5, 2) + drag(4, 1) + release(4, 1))
  assert.deepEqual(app.highlighted(1), [3, 4, 5, 6])
  app.keys("ctrl+insert", "escape")
  assert.deepEqual(app.highlighted(1), [])
  app.input(press(2, 2) + drag(4, 3) + release(4, 3) + copy)
  assert.deepEqual(app.copied(), ["界b\nsec", "second\nla"])
})

test("read-only form fields allow user copy but block edits and agent clipboard writes", () => {
  let cancels = 0
  const fields = [
    { name: "note", readOnly: true, defaultValue: "private", selectable: true, agent: "secret" },
    { name: "edit", selectable: true, defaultValue: "old" },
  ] as const
  const props = { id: "story", fields, onCancel: () => cancels++ }
  const app = mount(20, 2, (f) => Form.Root(f, props, (root) => Form.Content(root, f.rect)))
  assert.equal(app.focused(), "story:note/field")
  const agent = createAgent(app)
  const step = { ref: "story:note", action: "press", args: ["shift+home", "ctrl+insert", "cmd+c"] }
  const result = agent.act({ steps: [step] })
  assert.equal(result.ok, true, result.error)
  assert.deepEqual(app.copied(), [])
  assert.equal(JSON.stringify(agent.snapshot()).includes("private"), false)
  app.keys("ctrl+insert", "X", "delete", "escape")
  app.keys("escape", "tab", "shift+home")
  assert.equal(cancels, 1)
  app.type("new")
  assert.deepEqual(app.copied(), ["private"])
  assert.deepEqual(app.screen(), ["private", "new"])
})

test("release without a drag leaves the cursor ready for word selection", () => {
  const app = mount(20, 1, (f) => input(f, { defaultValue: "one two", selectable: true }), {
    motion: false,
  })
  app.input(press(7) + release(3))
  assert.notEqual(app.cell(4, 0).bg, 8)
  app.keys("ctrl+shift+left")
  assert.equal(app.copySelection(), "two")
  app.keys("left", "shift+left", "shift+right", "shift+right")
  assert.equal(app.copySelection(), "t")
})

test("release after horizontal scrolling doesn't replace another character", () => {
  let value = "abcdefghij"
  const app = mount(6, 1, (f) => {
    const props = { value, selectable: true, onValueChange: (v: string) => (value = v) }
    input(f, props, { ...f.rect, columns: 5 })
  })
  app.press("home")
  app.input(press(0) + drag(5) + release(5))
  app.type("X")
  assert.equal(value, "Xfghij")
})

test("textarea drag reaches a wrap boundary but stops on the last row dragged to", () => {
  const props = { defaultValue: "abcdefghijklmnop", selectable: true }
  const app = mount(6, 3, (f) => area(f, props, { x: 0, y: 0, columns: 4, rows: 2 }))
  app.press("home")
  app.input(press(0) + drag(2) + release(5) + copy)
  app.input(press(0) + drag(1, 2))
  app.input(release(1, 2) + copy)
  assert.deepEqual(app.copied(), ["abcd", "abcdefghi"])
})

test("a drag uses visible graphemes and ends on blur or disable", () => {
  const props = { defaultValue: "1234界xyz", selectable: true }
  const app = mount(14, 3, (f) => {
    input(f, props, { x: 2, y: 0, columns: 6, rows: 1 })
    input(f, { id: "other", selectable: true }, { ...f.rect, y: 2, rows: 1 })
  })
  app.input(press(3) + drag(5, 2) + release(5, 2))
  assert.equal(app.copySelection(), "界x")
  app.input(press(2) + drag(5) + "\x1b[O")
  assert.deepEqual(app.highlighted(), [])
  app.input(press(2) + drag(5))
  app.press("tab")
  app.input(drag(7) + release(7))
  app.press("tab")
  assert.equal(app.copySelection(), "")
  app.input(press(2) + drag(4))
  props.selectable = false
  app.redraw()
  app.input(drag(6) + release(6))
  props.selectable = true
  app.redraw()
  assert.equal(app.copySelection(), "")
})

test("external and ignored changes keep the cursor between graphemes", () => {
  const props = { value: "ab", selectable: true }
  const app = mount(12, 1, (f) => input(f, props))
  app.press("shift+left")
  props.value = "e\u0301!"
  app.redraw()
  app.keys("ctrl+insert", "shift+right")
  assert.equal(app.copySelection(), "e\u0301")
  props.value = `a界${cluster}b`
  app.redraw()
  app.keys("end", "left", "shift+left", "X", "shift+right")
  assert.equal(app.copySelection(), cluster)
})

test("a paste replaces only whole clusters and keeps the range if none fit", () => {
  const app = textarea(5, 2, "XY", { maxLength: 3 })
  app.press("shift+left")
  app.input(`\x1b[200~${cluster}\x1b[201~`)
  assert.equal(app.copySelection(), "Y")
  app.input(`\x1b[200~A\u0301${"Z".repeat(10000)}\x1b[201~`)
  assert.deepEqual(app.screen(), ["XA\u0301", ""])
})

test("newline markers paint empty rows and never spill onto unselected characters at a clip edge", () => {
  const empty = textarea(8, 3, "A\n\nB")
  empty.keys("home", "shift+left")
  assert.equal(empty.copySelection(), "\n")
  assert.deepEqual(empty.highlighted(1), [0])
  empty.press("delete")
  assert.deepEqual(empty.screen(), ["A", "B", ""])
  for (const separator of ["\n", " "]) {
    const app = textarea(3, 2, `a界${separator}b`)
    app.keys("left", "shift+left")
    assert.equal(app.copySelection(), separator)
    assert.deepEqual(app.highlighted(), [])
  }
})

test("a pane never highlights a clipped character, space, or offscreen newline", () => {
  const app = pane(3, ["abc def", "ab界"])
  app.keys("shift+right", "shift+right", "shift+right", "escape", "shift+right", "ctrl+insert")
  assert.deepEqual(app.highlighted(), [])
  app.keys("shift+end", "shift+right", "shift+end", "ctrl+insert")
  assert.deepEqual(app.copied(), [" ", " def\nab界"])
  assert.deepEqual([app.highlighted(), app.highlighted(1)], [[], [0, 1]])
  app.resize(7, 2)
  assert.deepEqual(
    [app.highlighted(), app.highlighted(1)],
    [
      [3, 4, 5, 6],
      [0, 1, 2, 3],
    ],
  )
})

test("shift+click on an unfocused part and foreign-button releases do not create or move selections", () => {
  const app = mount(12, 2, (f) => {
    input(
      f,
      { id: "a", selectable: true, defaultValue: "hello" },
      { x: 0, y: 0, columns: 10, rows: 1 },
    )
    input(
      f,
      { id: "b", selectable: true, defaultValue: "world" },
      { x: 0, y: 1, columns: 10, rows: 1 },
    )
  })
  app.input("\x1b[<4;3;2M\x1b[<4;3;2m")
  assert.equal(app.copySelection(), "")
  app.input("\x1b[<0;2;2M\x1b[<32;4;2M\x1b[<2;8;2M\x1b[<2;8;2m")
  assert.equal(app.copySelection(), "or")
})

test("pane selection scrolls with the keyboard and tracks edits between endpoints", () => {
  const lines = ["abc", "d", "efg", "last"]
  const app = pane(8, lines)
  app.keys("shift+end", "shift+down", "shift+down")
  assert.deepEqual(
    app.screen().map((line) => line[0]),
    ["d", "e"],
  )
  lines.push("new")
  app.redraw()
  lines[1] = "new"
  app.redraw()
  assert.equal(app.copySelection(), "abc\nnew\nefg")
  lines.splice(0, lines.length, "replacement")
  app.redraw()
  assert.equal(app.copySelection(), "")
  app.keys("shift+right")
  assert.equal(app.copySelection(), "r")
  app.unhandled.length = 0
  app.keys("ctrl+shift+up", "alt+shift+down")
  assert.deepEqual(app.unhandled, ["up", "down"])
})

test("removing a blank line clears the range that ended on it", () => {
  const lines = ["a", ""]
  const app = pane(6, lines)
  app.keys("shift+end", "shift+right", "ctrl+insert", "shift+left", "ctrl+insert", "shift+right")
  lines.pop()
  app.redraw()
  app.press("ctrl+insert")
  assert.deepEqual(app.copied(), ["a\n", "a"])
})

test("a custom viewport never selects the lines its body replaced", () => {
  let custom = false
  let selected = ""
  const app = mount(12, 2, (f) => {
    ScrollArea.Root(f, { selectable: true, lines: ["not shown"] }, (root) => {
      ScrollArea.Viewport(root, f.rect, custom ? () => text(f, 0, 0, "custom") : null)
      selected = root.api.selectedText()
      assert.equal(root.api.hasSelection(), selected !== "")
    })
  })
  app.press("shift+end")
  assert.equal(selected, "not shown")
  custom = true
  app.redraw()
  app.input(press(1) + drag(4) + release(4) + copy)
  assert.equal(selected, "")
  assert.deepEqual(app.copied(), [])
})

test("Escape cancels a live press but reaches the app after the target disappears", () => {
  let visible = true
  const app = mount(10, 1, (f) => {
    if (visible) {
      input(f, { selectable: true, defaultValue: "press" })
    }
  })
  app.input(press(0))
  app.press("escape")
  assert.deepEqual(app.unhandled, [])
  app.input(press(0) + drag(2))
  visible = false
  app.redraw()
  app.press("escape")
  assert.deepEqual(app.unhandled, ["escape"])
})

test("wrapping and vertical selection use the terminal's ambiguous character width", () => {
  const app = textarea(4, 3, "αβγδεζ")
  assert.deepEqual(app.screen(), ["αβγδ", "εζ", ""])
  app.frame.cells.ambiguousWidth = 2
  app.redraw()
  assert.deepEqual(app.screen(), ["αβ", "γδ", "εζ"])
  app.keys("shift+up")
  assert.equal(app.copySelection(), "δεζ")
  assert.deepEqual(app.frame.cursor, { x: 2, y: 1 })
})
