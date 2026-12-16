import assert from "node:assert/strict"
import { test } from "node:test"
import {
  createKeyReader,
  createTestApp,
  drawShader,
  type Key,
  Listbox,
  rgb,
  ScrollArea,
  split,
  text,
} from "../src/index.ts"

const fruits = ["apple", "banana", "cherry"].map((value) => ({ value, label: value }))

const keyShape = (key: Key) => ({
  name: key.name,
  text: key.text,
  base: key.base,
  ctrl: key.ctrl,
  alt: key.alt,
  shift: key.shift,
})

test("a test app clicks what it finds on the screen, and turns the wheel", () => {
  const picked: string[] = []
  const scrolled: number[] = []
  const lines = Array.from({ length: 20 }, (_, index) => `line ${index}`)
  const app = createTestApp({
    mouse: true,
    columns: 30,
    rows: 4,
    view: (frame) => {
      const [left, right] = split(frame.rect, "columns", [12, -1])
      Listbox.Root(
        frame,
        { id: "fruit", items: fruits, onValueChange: (value) => picked.push(value) },
        (root) => Listbox.Content(root, left),
      )
      ScrollArea.Root(
        frame,
        { id: "log", lines, onOffsetChange: (offset) => scrolled.push(offset) },
        (root) => ScrollArea.Viewport(root, right),
      )
    },
  })
  const cherry = app.find("cherry")
  assert.deepEqual(cherry, { x: 1, y: 2 })
  app.click(cherry?.x ?? 0, cherry?.y ?? 0)
  assert.deepEqual(picked, ["cherry"])
  assert.equal(app.find("nowhere"), null)
  app.wheel(15, 1, "down")
  app.wheel(15, 1, "down")
  app.wheel(15, 1, "up")
  assert.deepEqual(scrolled, [3, 6, 3])
  assert.equal(app.find("line 3")?.x, 12)
})

test("a test app with mouse motion off still clicks and scrolls", () => {
  const picked: string[] = []
  const offsets: number[] = []
  const items = Array.from({ length: 10 }, (_, index) => ({
    value: `i${index}`,
    label: `Item ${index}`,
  }))
  const lines = Array.from({ length: 20 }, (_, index) => `line ${index}`)
  const app = createTestApp({
    mouse: { motion: false },
    columns: 30,
    rows: 3,
    view: (frame) => {
      const [left, right] = split(frame.rect, "columns", [10, -1])
      Listbox.Root(
        frame,
        { id: "items", items, onValueChange: (value) => picked.push(value) },
        (root) => Listbox.Content(root, left),
      )
      ScrollArea.Root(
        frame,
        { id: "log", lines, onOffsetChange: (offset) => offsets.push(offset) },
        (root) => ScrollArea.Viewport(root, right),
      )
    },
  })
  const at = app.find("Item 2")
  assert.ok(at)
  app.click(at.x, at.y)
  assert.deepEqual(picked, ["i2"])
  app.wheel(15, 1, "down")
  assert.deepEqual(offsets, [3])
})

test("a view can turn the mouse off for its parts", () => {
  let capture = true
  const picked: string[] = []
  const app = createTestApp({
    mouse: true,
    columns: 20,
    rows: 3,
    view: (frame) => {
      frame.mouse = capture
      Listbox.Root(
        frame,
        { id: "fruit", items: fruits, onValueChange: (value) => picked.push(value) },
        (root) => Listbox.Content(root, frame.rect),
      )
    },
  })
  const banana = app.find("banana")
  assert.ok(banana)
  app.click(banana.x, banana.y)
  assert.deepEqual(picked, ["banana"])
  capture = false
  app.frame.redraw()
  const apple = app.find("apple")
  assert.ok(apple)
  app.click(apple.x, apple.y)
  assert.deepEqual(picked, ["banana"], "the parts take no clicks while capture is off")
})

test("press sends Space as a terminal does, with its modifiers", () => {
  const pressed: Key[] = []
  const app = createTestApp({
    columns: 10,
    rows: 2,
    view: (frame) => text(frame, 0, 0, "space"),
    keys: (key) => {
      pressed.push(key)
      return true
    },
  })
  app.press("space")
  app.press("ctrl+space")
  app.press("shift+space")
  const reader = createKeyReader()
  const real = [" ", "\x00", "\x1b[32;2u"].map((input) => keyShape(reader.read(input)[0]))
  assert.deepEqual(pressed.map(keyShape), real)
})

test("find counts wide characters as the two cells they take", () => {
  const app = createTestApp({
    columns: 20,
    rows: 2,
    view: (frame) => text(frame, 0, 1, "日本 go"),
  })
  assert.deepEqual(app.find("go"), { x: 5, y: 1 })
  assert.deepEqual(app.find("本"), { x: 2, y: 1 })
})

test("a test app's cells say how they're drawn", () => {
  const app = createTestApp({
    columns: 12,
    rows: 2,
    view: (frame) => {
      text(frame, 0, 0, "ok", { fg: 2, bold: true })
      text(frame, 3, 0, "link", { fg: "#ff8800", underline: true, link: "https://example.com" })
      text(frame, 9, 0, "日")
      drawShader(frame, { x: 0, y: 1, columns: 1, rows: 1 }, () => rgb(1, 0, 0))
    },
  })
  const ok = app.cell(0, 0)
  assert.equal(ok.text, "o")
  assert.equal(ok.fg, 2)
  assert.equal(ok.bg, "default")
  assert.ok(ok.bold && !ok.dim && !ok.italic)
  const link = app.cell(3, 0)
  assert.equal(link.fg, "#ff8800")
  assert.ok(link.underline)
  assert.equal(link.link, "https://example.com")
  assert.equal(app.cell(9, 0).text, "日")
  assert.equal(app.cell(10, 0).text, "")
  assert.equal(app.cell(2, 0).text, " ")
  // A shader's pixels: the top one red, the bottom one too.
  assert.equal(app.cell(0, 1).fg, "#ff0000")
  assert.equal(app.cell(0, 1).bg, "#ff0000")
  // Off the screen: nothing.
  assert.equal(app.cell(40, 0).text, "")
})

test("a test app reports a cell's pixel size, follows a resize, and falls back to unknown", () => {
  const app = createTestApp({
    columns: 10,
    rows: 4,
    cellSize: { width: 8, height: 16 },
    view: () => {},
  })
  assert.deepEqual(app.frame.cellSize, { width: 8, height: 16 })
  assert.deepEqual(app.frame.pixelSize, { width: 80, height: 64 })
  app.resize(20, 4)
  assert.deepEqual(app.frame.cellSize, { width: 8, height: 16 }, "a cell's size still holds")
  assert.deepEqual(app.frame.pixelSize, { width: 160, height: 64 })
  app.resize(20, 4, { pixelSize: { width: 300, height: 100 } })
  assert.deepEqual(app.frame.pixelSize, { width: 300, height: 100 })
  assert.deepEqual(app.frame.cellSize, { width: 8, height: 16 }, "the reported cell wins")

  const inferred = createTestApp({
    columns: 10,
    rows: 4,
    pixelSize: { width: 80, height: 64 },
    view: () => {},
  })
  assert.deepEqual(inferred.frame.cellSize, { width: 8, height: 16 })
  inferred.resize(20, 4, { pixelSize: { width: 300, height: 100 } })
  assert.deepEqual(inferred.frame.cellSize, { width: 15, height: 25 }, "worked out from the screen")
  assert.deepEqual(inferred.frame.pixelSize, { width: 300, height: 100 })

  const unknown = createTestApp({ columns: 10, rows: 4, view: () => {} })
  assert.equal(unknown.frame.cellSize, null)
  assert.equal(unknown.frame.pixelSize, null)
})

test("a view that fills the style table is drawn again from the table that's left", () => {
  let filled = false
  const app = createTestApp({
    columns: 6,
    rows: 1,
    view: (frame) => {
      text(frame, 0, 0, "ok", { fg: "#ff0000" })
      if (!filled) {
        filled = true
        // More styles than the table holds, once: the frame drawn before it filled holds ids
        // the table no longer has.
        for (let index = 0; index < 200_000; index++) {
          frame.styles.style({
            fg: `#${((index * 2654435761) & 0xffffff).toString(16).padStart(6, "0")}`,
          })
        }
      }
    },
  })
  assert.deepEqual(app.screen(), ["ok"])
  assert.ok(app.frame.styles.foregrounds.length < 200_000, "the table keeps only what it can hold")
  assert.equal(app.cell(0, 0).fg, "#ff0000", "the cell's style is the one the view asked for")
})
