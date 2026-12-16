import assert from "node:assert/strict"
import { test } from "node:test"
import { createAgent } from "../src/agent/agent.ts"
import { createTestApp, Form, Input, ScrollArea, Textarea, text } from "../src/index.ts"

const press = (x: number, y: number) => `\x1b[<0;${x + 1};${y + 1}M`
const drag = (x: number, y: number) => `\x1b[<32;${x + 1};${y + 1}M`
const release = (x: number, y: number) => `\x1b[<0;${x + 1};${y + 1}m`

test("selection belongs to one field, and turning it off drops the range", () => {
  let selectable = true
  let interrupts = 0
  const app = createTestApp({
    columns: 14,
    rows: 2,
    view: (frame) => {
      Input.Root(frame, { id: "one", defaultValue: "first", selectable }, (root) =>
        Input.Field(root, { ...frame.rect, rows: 1 }),
      )
      Input.Root(frame, { id: "two", defaultValue: "other" }, (root) =>
        Input.Field(root, { ...frame.rect, y: 1, rows: 1 }),
      )
    },
    keys: (key) => {
      if (key.ctrl && key.text === "c") {
        interrupts++
        return true
      }
      return false
    },
  })
  app.input("\x1b[1;2D\x1b[1;2D\x03")
  assert.deepEqual(app.copied(), ["st"])
  assert.equal(app.cell(3, 0).bg, 8)
  assert.notEqual(app.cell(2, 0).bg, 8)
  selectable = false
  app.frame.redraw()
  app.settle()
  assert.notEqual(app.cell(3, 0).bg, 8)
  selectable = true
  app.frame.redraw()
  app.settle()
  app.press("ctrl+c")
  app.type("X")
  app.press("tab")
  app.press("shift+left")
  app.press("ctrl+c")
  app.type("Y")
  assert.deepEqual(app.screen(), ["firXst", "otheYr"])
  assert.equal(interrupts, 2)
  assert.equal(app.frame.mouse, false)
})

test("a field replaces the selected graphemes once and preserves the suffix and canceled range", () => {
  let value = "a界e\u0301b"
  let cancel = true
  const changes: string[] = []
  const app = createTestApp({
    columns: 12,
    rows: 1,
    view: (frame) =>
      Input.Root(
        frame,
        {
          value,
          selectable: true,
          maxLength: 5,
          style: { fg: 2, bold: true },
          theme: { selection: { bg: 4 } },
          onValueChange: (next, details) => {
            changes.push(next)
            if (cancel) {
              details.cancel()
            } else {
              value = next
            }
          },
        },
        (root) => Input.Field(root, frame.rect),
      ),
  })
  app.press("left")
  app.press("shift+left")
  app.press("shift+left")
  assert.deepEqual(changes, [])
  for (const x of [1, 2, 3]) {
    const { fg, bg, bold } = app.cell(x, 0)
    assert.deepEqual({ fg, bg, bold }, { fg: 2, bg: 4, bold: true })
  }
  assert.notEqual(app.cell(4, 0).bg, 4)
  app.press("backspace")
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["界e\u0301"])
  cancel = false
  app.input("\x1b[200~X\nYZ\x1b[201~")
  assert.deepEqual(changes, ["ab", "aX Yb"])
  assert.equal(value, "aX Yb")
  assert.deepEqual(app.frame.cursor, { x: 4, y: 0 })
})

test("a wrapped selection follows source text across a resize and a real newline", () => {
  let value = "hello world\nend"
  const app = createTestApp({
    columns: 6,
    rows: 3,
    view: (frame) =>
      Textarea.Root(
        frame,
        { value, selectable: true, onValueChange: (next) => (value = next) },
        (root) => Textarea.Field(root, frame.rect),
      ),
  })
  app.press("shift+up")
  app.press("shift+up")
  assert.equal(app.cell(3, 0).bg, 8)
  assert.equal(app.cell(4, 1).bg, 8)
  app.resize(14, 2)
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["lo world\nend"])
  app.press("shift+right")
  app.press("delete")
  assert.equal(value, "hell")
  app.press("ctrl+a")
  app.press("shift+end")
  app.press("enter")
  assert.equal(value, "\n")
})

test("a drag and Shift-click in a scrolled textarea follow the original text across a wrap", () => {
  const app = createTestApp({
    columns: 5,
    rows: 3,
    mouse: true,
    view: (frame) => {
      Input.Root(frame, { id: "top", defaultValue: "top" }, (root) =>
        Input.Field(root, { ...frame.rect, rows: 1 }),
      )
      Textarea.Root(
        frame,
        { id: "note", defaultValue: "hidden\nhello world", selectable: true },
        (root) => Textarea.Field(root, { ...frame.rect, y: 1, rows: 2 }),
      )
    },
  })
  assert.deepEqual(app.screen(), ["top", "hello", "world"])
  assert.equal(app.focused(), "top/field")
  app.input(press(1, 1) + drag(3, 2) + release(3, 2))
  assert.equal(app.focused(), "note/field")
  assert.equal(app.cell(1, 1).bg, 8)
  assert.equal(app.cell(2, 2).bg, 8)
  app.press("ctrl+c")
  app.input("\x1b[<4;2;3M\x1b[<4;2;3m")
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["ello wor", "ello w"])
})

test("a reverse drag over scrolled rows copies only the source inside the pane", () => {
  const app = createTestApp({
    columns: 12,
    rows: 4,
    mouse: true,
    view: (frame) =>
      ScrollArea.Root(
        frame,
        { lines: ["hidden", "a界b", "second", "last"], selectable: true, defaultOffset: 1 },
        (area) => ScrollArea.Viewport(area, { x: 2, y: 1, columns: 8, rows: 2 }),
      ),
  })
  app.input(press(5, 2) + drag(4, 1) + release(4, 1))
  assert.equal(app.cell(3, 1).bg, 8)
  assert.equal(app.cell(4, 1).bg, 8)
  assert.notEqual(app.cell(2, 1).bg, 8)
  assert.notEqual(app.cell(9, 1).bg, 8)
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["界b\nsec"])
  app.press("escape")
  assert.notEqual(app.cell(3, 1).bg, 8)
  app.wheel(3, 1, "down")
  assert.ok(app.screen()[1].includes("second"))
})

test("read-only fields in a form opt in to copy, never to editing", () => {
  let cancels = 0
  const app = createTestApp({
    columns: 20,
    rows: 4,
    view: (frame) =>
      Form.Root(
        frame,
        {
          id: "story",
          onCancel: () => {
            cancels++
          },
          fields: [
            { name: "skip", readOnly: true, defaultValue: "fixed" },
            { name: "off", disabled: true, defaultValue: "off", selectable: true },
            { name: "title", readOnly: true, defaultValue: "copy", selectable: true },
            { name: "edit", selectable: true, defaultValue: "old" },
          ],
        },
        (form) => Form.Content(form, frame.rect),
      ),
  })
  assert.equal(app.focused(), "story:title/field")
  app.press("shift+home")
  app.press("ctrl+c")
  app.type("X")
  app.press("delete")
  app.press("escape")
  assert.equal(cancels, 0)
  app.press("escape")
  assert.equal(cancels, 1)
  app.press("tab")
  app.press("shift+home")
  app.type("new")
  assert.deepEqual(app.copied(), ["copy"])
  assert.deepEqual(app.screen(), ["fixed", "off", "copy", "new"])
})

test("a release without a drag leaves the cursor ready for word selection", () => {
  const app = createTestApp({
    columns: 20,
    rows: 1,
    mouse: { motion: false },
    view: (frame) =>
      Input.Root(frame, { defaultValue: "one two", selectable: true }, (root) =>
        Input.Field(root, frame.rect),
      ),
  })
  app.input(press(7, 0) + release(3, 0))
  assert.notEqual(app.cell(4, 0).bg, 8)
  app.press("ctrl+shift+left")
  app.press("ctrl+c")
  app.press("left")
  app.press("shift+left")
  app.press("shift+right")
  app.press("shift+right")
  app.press("ctrl+c")
  app.press("right")
  app.type("!")
  assert.deepEqual(app.copied(), ["two", "t"])
  assert.deepEqual(app.screen(), ["one t!wo"])
})

test("releasing a drag after the input scrolls doesn't replace another character", () => {
  let value = "abcdefghij"
  const app = createTestApp({
    columns: 6,
    rows: 1,
    mouse: true,
    view: (frame) =>
      Input.Root(
        frame,
        { value, selectable: true, onValueChange: (next) => (value = next) },
        (root) => Input.Field(root, { ...frame.rect, columns: 5 }),
      ),
  })
  app.press("home")
  app.input(press(0, 0) + drag(5, 0) + release(5, 0))
  app.type("X")
  assert.equal(value, "Xfghij")
})

test("a textarea drag reaches the wrap boundary and stops on the last row dragged to", () => {
  const app = createTestApp({
    columns: 6,
    rows: 3,
    mouse: true,
    view: (frame) =>
      Textarea.Root(frame, { defaultValue: "abcdefghijklmnop", selectable: true }, (root) =>
        Textarea.Field(root, { ...frame.rect, columns: 4, rows: 2 }),
      ),
  })
  app.press("home")
  app.input(press(0, 0) + drag(2, 0) + release(5, 0))
  app.press("ctrl+c")
  app.input(press(0, 0) + drag(1, 2))
  app.input(release(1, 2))
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["abcd", "abcdefghi"])
})

test("a drag in a horizontally scrolled input uses the visible graphemes and ends on blur", () => {
  let enable = true
  const app = createTestApp({
    columns: 14,
    rows: 3,
    mouse: true,
    view: (frame) => {
      Input.Root(frame, { id: "scrolled", defaultValue: "1234界xyz", selectable: enable }, (root) =>
        Input.Field(root, { x: 2, y: 0, columns: 6, rows: 1 }),
      )
      Input.Root(frame, { id: "other", defaultValue: "other", selectable: true }, (root) =>
        Input.Field(root, { x: 0, y: 2, columns: 12, rows: 1 }),
      )
    },
  })
  assert.equal(app.screen()[0], "  界xyz")
  app.input(press(3, 0) + drag(5, 2) + release(5, 2))
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["界x"])
  app.input(press(2, 0) + drag(5, 0))
  app.press("tab")
  app.input(drag(7, 0) + release(7, 0))
  assert.equal(app.focused(), "other/field")
  app.press("tab")
  app.press("ctrl+c")
  app.input(press(2, 0) + drag(4, 0))
  enable = false
  app.frame.redraw()
  app.settle()
  app.input(drag(6, 0) + release(6, 0))
  enable = true
  app.frame.redraw()
  app.settle()
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["界x"])
})

test("a changed controlled value drops the old range and leaves the cursor between graphemes", () => {
  let value = "ab"
  const app = createTestApp({
    columns: 9,
    rows: 1,
    view: (frame) =>
      Input.Root(frame, { value, selectable: true }, (root) => Input.Field(root, frame.rect)),
  })
  app.press("shift+left")
  value = "e\u0301!"
  app.frame.redraw()
  app.settle()
  app.press("ctrl+c")
  app.press("shift+right")
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["e\u0301"])
})

test("a length limit never splits a pasted cluster or deletes the range when none fits", () => {
  const app = createTestApp({
    columns: 5,
    rows: 2,
    view: (frame) =>
      Textarea.Root(frame, { defaultValue: "XY", selectable: true, maxLength: 3 }, (root) =>
        Textarea.Field(root, frame.rect),
      ),
  })
  app.press("shift+left")
  app.input("\x1b[200~\u{1f469}\u200d\u{1f4bb}\x1b[201~")
  app.press("ctrl+c")
  app.input(`\x1b[200~A\u0301${"Z".repeat(10000)}\x1b[201~`)
  assert.deepEqual(app.copied(), ["Y"])
  assert.deepEqual(app.screen(), ["XA\u0301", ""])
})

test("selecting only a newline leaves a visible mark on an empty row", () => {
  const app = createTestApp({
    columns: 8,
    rows: 3,
    view: (frame) =>
      Textarea.Root(frame, { defaultValue: "A\n\nB", selectable: true }, (root) =>
        Textarea.Field(root, frame.rect),
      ),
  })
  app.press("home")
  app.press("shift+left")
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["\n"])
  assert.equal(app.cell(0, 1).bg, 8)
  assert.notEqual(app.cell(1, 1).bg, 8)
  app.press("delete")
  assert.deepEqual(app.screen(), ["A", "B", ""])
})

test("a pane highlights only the visible part of the selected text", () => {
  const app = createTestApp({
    columns: 3,
    rows: 2,
    view: (frame) =>
      ScrollArea.Root(frame, { lines: ["abcdef", "ab界"], selectable: true }, (root) =>
        ScrollArea.Viewport(root, frame.rect),
      ),
  })
  app.press("shift+end")
  app.press("escape")
  app.press("shift+left")
  app.press("ctrl+c")
  assert.notEqual(app.cell(2, 0).bg, 8)
  app.press("shift+right")
  app.press("shift+right")
  app.press("shift+end")
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["f", "\nab界"])
  assert.notEqual(app.cell(2, 0).bg, 8)
  assert.equal(app.cell(1, 1).bg, 8)
  assert.notEqual(app.cell(2, 1).bg, 8)
  app.resize(6, 2)
  assert.equal(app.cell(5, 0).bg, 8)
  assert.equal(app.cell(3, 1).bg, 8)
})

test("pane selection follows the keyboard across the viewport and survives appended lines", () => {
  const lines = ["abc", "d", "efg", "last"]
  let selected = ""
  const reasons: string[] = []
  const app = createTestApp({
    columns: 8,
    rows: 2,
    view: (frame) =>
      ScrollArea.Root(
        frame,
        {
          lines,
          selectable: true,
          onOffsetChange: (_, details) => reasons.push(details.reason),
        },
        (root) => {
          ScrollArea.Viewport(root, frame.rect)
          selected = root.api.selectedText()
        },
      ),
  })
  app.press("shift+end")
  app.press("shift+down")
  app.press("shift+down")
  assert.equal(selected, "abc\nd\nefg")
  assert.deepEqual(reasons, ["keyboard"])
  lines.push("new")
  app.frame.redraw()
  app.settle()
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["abc\nd\nefg"])
  lines[1] = "new"
  app.frame.redraw()
  app.settle()
  assert.equal(selected, "abc\nnew\nefg")
  assert.equal(app.cell(2, 0).bg, 8)
  lines.splice(0, lines.length, "replacement")
  app.frame.redraw()
  app.settle()
  assert.equal(selected, "")
  app.press("shift+right")
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["abc\nd\nefg", "r"])
})

test("a custom viewport never selects the lines its body replaced", () => {
  let custom = false
  let selected = ""
  const app = createTestApp({
    columns: 12,
    rows: 2,
    mouse: true,
    view: (frame) =>
      ScrollArea.Root(frame, { selectable: true, lines: ["not shown"] }, (root) => {
        ScrollArea.Viewport(root, frame.rect, custom ? () => text(frame, 0, 0, "custom") : null)
        selected = root.api.selectedText()
      }),
  })
  app.press("shift+end")
  assert.equal(selected, "not shown")
  custom = true
  app.frame.redraw()
  app.settle()
  app.input(press(1, 0) + drag(4, 0) + release(4, 0))
  app.press("ctrl+c")
  assert.equal(selected, "")
  assert.deepEqual(app.copied(), [])
})

test("an agent cannot copy a selected private value or see it in a snapshot", () => {
  const app = createTestApp({
    columns: 15,
    rows: 1,
    view: (frame) =>
      Form.Root(
        frame,
        {
          id: "profile",
          fields: [
            {
              name: "note",
              defaultValue: "private",
              readOnly: true,
              selectable: true,
              agent: "secret",
            },
          ],
        },
        (root) => Form.Content(root, frame.rect),
      ),
  })
  assert.equal(app.focused(), "profile:note/field")
  const agent = createAgent(app)
  const result = agent.act({
    steps: [{ ref: "profile:note", action: "press", args: ["shift+home", "ctrl+c"] }],
  })
  assert.equal(result.ok, true, result.error)
  assert.deepEqual(app.copied(), [])
  assert.equal(JSON.stringify(agent.snapshot()).includes("private"), false)
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["private"])
})

test("a controlled field that ignores a replacement never selects half a grapheme", () => {
  const cluster = "\u{1f469}\u200d\u{1f4bb}"
  const app = createTestApp({
    columns: 12,
    rows: 1,
    view: (frame) =>
      Input.Root(frame, { value: `a界${cluster}b`, selectable: true }, (root) =>
        Input.Field(root, frame.rect),
      ),
  })
  app.press("left")
  app.press("shift+left")
  app.type("X")
  app.press("shift+right")
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), [cluster])
})

test("removing a blank line clears the range that ended on it", () => {
  const lines = ["a", ""]
  const app = createTestApp({
    columns: 6,
    rows: 2,
    view: (frame) =>
      ScrollArea.Root(frame, { lines, selectable: true }, (root) =>
        ScrollArea.Viewport(root, frame.rect),
      ),
  })
  app.press("shift+end")
  app.press("shift+right")
  app.press("ctrl+c")
  app.press("shift+left")
  app.press("ctrl+c")
  app.press("shift+right")
  lines.pop()
  app.frame.redraw()
  app.settle()
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["a\n", "a"])
})

test("Escape cancels a live press but reaches the app after the target disappears", () => {
  let visible = true
  let escapes = 0
  const app = createTestApp({
    columns: 10,
    rows: 1,
    mouse: true,
    view: (frame) => {
      if (visible) {
        Input.Root(frame, { selectable: true, defaultValue: "press" }, (root) =>
          Input.Field(root, frame.rect),
        )
      }
    },
    keys: (key) => {
      if (key.name === "escape") {
        escapes++
        return true
      }
      return false
    },
  })
  app.input(press(0, 0))
  app.press("escape")
  assert.equal(escapes, 0)
  app.input(press(0, 0) + drag(2, 0))
  visible = false
  app.frame.redraw()
  app.settle()
  app.press("escape")
  assert.equal(escapes, 1)
})

test("wrapping and vertical selection use the terminal's ambiguous character width", () => {
  let width = 1
  const app = createTestApp({
    columns: 4,
    rows: 3,
    view: (frame) => {
      frame.cells.ambiguousWidth = width
      Textarea.Root(frame, { defaultValue: "αβγδεζ", selectable: true }, (root) =>
        Textarea.Field(root, frame.rect),
      )
    },
  })
  assert.deepEqual(app.screen(), ["αβγδ", "εζ", ""])
  width = 2
  app.frame.redraw()
  app.settle()
  assert.deepEqual(app.screen(), ["αβ", "γδ", "εζ"])
  app.press("shift+up")
  app.press("ctrl+c")
  assert.deepEqual(app.copied(), ["δεζ"])
  assert.deepEqual(app.frame.cursor, { x: 2, y: 1 })
})

test("a selected newline or wrapping space past a full row marks its last character", () => {
  for (const separator of ["\n", " "]) {
    const app = createTestApp({
      columns: 3,
      rows: 2,
      view: (frame) =>
        Textarea.Root(frame, { defaultValue: `a界${separator}b`, selectable: true }, (root) =>
          Textarea.Field(root, frame.rect),
        ),
    })
    app.press("left")
    app.press("shift+left")
    app.press("ctrl+c")
    assert.deepEqual(app.copied(), [separator])
    assert.notEqual(app.cell(0, 0).bg, 8)
    assert.equal(app.cell(1, 0).bg, 8)
    assert.equal(app.cell(2, 0).bg, 8)
  }
})
