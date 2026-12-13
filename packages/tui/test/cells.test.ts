import assert from "node:assert/strict"
import { test } from "node:test"
import {
  type Cells,
  clear,
  type Color,
  createCells,
  createStyles,
  drawBox,
  fill,
  rowText,
  setCell,
  setCluster,
  write,
} from "../src/index.ts"
import { CLUSTER } from "../src/cells/cells.ts"
import { PACKED, packedColor } from "../src/cells/style.ts"

test("writes clip to the edge, and a wide character never splits", () => {
  const cells = createCells(5, 1)
  assert.equal(write(cells, 0, 0, "ab漢字"), 5, "after the space that took the cut-off half")
  assert.equal(rowText(cells, 0), "ab漢 ")
  write(cells, 4, 0, "漢")
  assert.equal(rowText(cells, 0), "ab漢 ", "the last column can't hold half of it")
})

test("overwriting half of a wide character clears the other half", () => {
  const cells = createCells(4, 1)
  write(cells, 0, 0, "漢字")
  write(cells, 1, 0, "x")
  assert.equal(rowText(cells, 0), " x字")
  write(cells, 2, 0, "y")
  assert.equal(rowText(cells, 0), " xy ")
})

test("control characters are drawn as symbols, never sent", () => {
  const cells = createCells(6, 1)
  write(cells, 0, 0, "a\x1b[2Jb")
  assert.equal(rowText(cells, 0), "a␛[2Jb")
})

test("emoji clusters live in one cell pair", () => {
  const cells = createCells(4, 1)
  write(cells, 0, 0, "👨‍👩‍👧!")
  assert.equal(rowText(cells, 0), "👨‍👩‍👧! ")
})

test("a box draws its border and title, and gives the inside", () => {
  const cells = createCells(12, 3)
  const styles = createStyles()
  const inside = drawBox(
    cells,
    { x: 0, y: 0, columns: 12, rows: 3 },
    { title: "Chat", style: styles.style({ dim: true }) },
  )
  write(cells, inside.x, inside.y, "hi", 0, inside.x + inside.columns)
  assert.deepEqual(
    [0, 1, 2].map((row) => rowText(cells, row)),
    ["╭ Chat ────╮", "│hi        │", "╰──────────╯"],
  )
  fill(cells, inside)
  assert.equal(rowText(cells, 1), "│          │")
})

test("a box draws each border style", () => {
  const expected = {
    single: ["┌───┐", "│   │", "└───┘"],
    double: ["╔═══╗", "║   ║", "╚═══╝"],
    heavy: ["┏━━━┓", "┃   ┃", "┗━━━┛"],
    ascii: ["+---+", "|   |", "+---+"],
  } as const
  for (const border of ["single", "double", "heavy", "ascii"] as const) {
    const cells = createCells(5, 3)
    const inside = drawBox(cells, { x: 0, y: 0, columns: 5, rows: 3 }, { border })
    assert.deepEqual(inside, { x: 1, y: 1, columns: 3, rows: 1 }, border)
    assert.deepEqual(
      [0, 1, 2].map((row) => rowText(cells, row)),
      expected[border],
      border,
    )
  }
})

test("a box title is cut to fit the top edge and never covers a corner", () => {
  const cells = createCells(10, 2)
  drawBox(cells, { x: 0, y: 0, columns: 10, rows: 2 }, { border: "single", title: "Conversation" })
  assert.equal(rowText(cells, 0), "┌ Conve… ┐")
  const wide = createCells(9, 2)
  drawBox(wide, { x: 0, y: 0, columns: 9, rows: 2 }, { border: "single", title: "漢字漢字" })
  assert.equal(rowText(wide, 0), "┌ 漢字… ┐")
  const narrow = createCells(4, 2)
  drawBox(narrow, { x: 0, y: 0, columns: 4, rows: 2 }, { border: "single", title: "Chat" })
  assert.equal(rowText(narrow, 0), "┌──┐", "no room for a title")
})

test("a box too small for a border draws nothing and has an empty inside", () => {
  const cells = createCells(4, 3)
  for (const rect of [
    { x: 1, y: 1, columns: 1, rows: 2 },
    { x: 1, y: 1, columns: 3, rows: 1 },
    { x: 1, y: 1, columns: 0, rows: 0 },
  ]) {
    assert.deepEqual(drawBox(cells, rect, { title: "Chat" }), { x: 1, y: 1, columns: 0, rows: 0 })
  }
  assert.deepEqual(
    [0, 1, 2].map((row) => rowText(cells, row)),
    ["    ", "    ", "    "],
  )
  const smallest = drawBox(cells, { x: 1, y: 1, columns: 2, rows: 2 }, { border: "ascii" })
  assert.deepEqual(smallest, { x: 2, y: 2, columns: 0, rows: 0 })
  assert.deepEqual(
    [0, 1, 2].map((row) => rowText(cells, row)),
    ["    ", " ++ ", " ++ "],
  )
})

test("a joined BMP pictograph takes two cells", () => {
  const cells = createCells(6, 1)
  write(cells, 0, 0, "❤‍❤x")
  assert.deepEqual(Array.from(cells.widths.subarray(0, 6)), [2, 0, 1, 1, 1, 1])
})

const pieces = [
  "a",
  "bc ",
  "漢字",
  "e\u0301",
  "👨‍👩‍👧",
  "❤️",
  "🇯🇵",
  "x\x1b",
  "\ud800",
  "\udc00",
  "\u{10ffff}",
  "1234567890",
  "ｱｲｳ",
]

const points = [0x61, 0x6f22, 0x1f600, 0x10ffff, 0xd800, 0xdc00, 0x110000, -5, Number.NaN, 0x0a]

const clusters = ["\ud83d\ude00", "a\udc00", "\ud800", "👨‍👩‍👧", "x\x1b", ""]

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/
const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/

function seeded(seed: number) {
  let state = seed >>> 0
  return (limit: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state % limit
  }
}

/** Asserts every wide character is whole, and no cell or cluster holds what can't be drawn. */
function assertWhole(cells: Cells, note: string) {
  for (let row = 0; row < cells.rows; row++) {
    const rowStart = row * cells.columns
    for (let column = 0; column < cells.columns; column++) {
      const at = rowStart + column
      if (cells.widths[at] === 2) {
        assert.ok(column + 1 < cells.columns, `${note}: half a wide character ends row ${row}`)
        assert.equal(cells.widths[at + 1], 0, `${note}: no continuation at ${row},${column}`)
      } else if (cells.widths[at] === 0) {
        assert.ok(column > 0, `${note}: half a wide character starts row ${row}`)
        assert.equal(cells.widths[at - 1], 2, `${note}: a loose half at ${row},${column}`)
      }
      if (cells.chars[at] >= CLUSTER) {
        assert.ok(
          cells.chars[at] - CLUSTER < cells.clusters.length,
          `${note}: a cell with no cluster`,
        )
      }
    }
    const text = rowText(cells, row)
    assert.doesNotMatch(text, CONTROL, `${note}: a control code in row ${row}`)
    assert.doesNotMatch(text, LONE, `${note}: a lone surrogate in row ${row}`)
  }
  for (const cluster of cells.clusters) {
    assert.doesNotMatch(cluster, CONTROL, `${note}: a control code in a cluster`)
    assert.doesNotMatch(cluster, LONE, `${note}: a lone surrogate in a cluster`)
  }
}

test("characters stay whole through writes, fills and clips, over anything they land on", () => {
  const next = seeded(7)
  const cells = createCells(11, 5)
  for (let step = 0; step < 500; step++) {
    const op = next(6)
    const x = next(18) - 6
    const y = next(9) - 2
    const style = next(3)
    if (op === 0) {
      write(cells, x, y, pieces[next(pieces.length)], style, x + next(15) - 4, x - next(4))
    } else if (op === 1) {
      write(cells, x, y, pieces[next(pieces.length)], style, next(20) - 6, next(9) - 3)
    } else if (op === 2) {
      fill(cells, { x, y, columns: next(17) - 5, rows: next(9) - 3 }, style)
    } else if (op === 3) {
      setCell(cells, x, y, points[next(points.length)], style)
    } else if (op === 4) {
      setCluster(cells, x, y, clusters[next(clusters.length)], style)
    } else {
      clear(cells)
    }
    assertWhole(cells, `step ${step}`)
  }
})

test("lone surrogates and code points that can't exist are drawn as the replacement character", () => {
  const cells = createCells(4, 3)
  write(cells, 0, 0, "\ud800a\udc00b")
  assert.equal(rowText(cells, 0), "�a�b")
  setCell(cells, 0, 1, 0xd800)
  setCell(cells, 1, 1, 0x110000)
  setCell(cells, 2, 1, -1)
  setCell(cells, 3, 1, 0x41)
  assert.equal(rowText(cells, 1), "���A")
  setCluster(cells, 0, 2, "\ud800")
  setCluster(cells, 1, 2, "\ud83d\ude00")
  setCluster(cells, 2, 2, "a\udc00")
  setCluster(cells, 3, 2, "\ud83d")
  assert.equal(rowText(cells, 2), "�😀��", "a whole pair stays whole")
})

test("a cluster keeps no half of a surrogate pair", () => {
  const cells = createCells(4, 2)
  write(cells, 0, 0, "\ud800\u0301")
  assert.equal(rowText(cells, 0).trimEnd(), "\ufffd\u0301", "the mark stays with the replacement")
  assert.equal(cells.widths[0], 1)
  write(cells, 0, 1, "\udc00\u0301z")
  assert.equal(rowText(cells, 1).trimEnd(), "\ufffd\u0301z")
  for (let row = 0; row < 2; row++) {
    assert.doesNotMatch(rowText(cells, row), LONE, `row ${row}`)
  }
  for (const cluster of cells.clusters) {
    assert.doesNotMatch(cluster, LONE, "a stored cluster")
  }
  const whole = createCells(4, 1)
  write(whole, 0, 0, "👨‍👩‍👧\u0301")
  assert.equal(rowText(whole, 0).trimEnd(), "👨‍👩‍👧\u0301", "a whole cluster is kept as it is")
})

test("a code point that isn't a whole number is drawn as the replacement character", () => {
  const cells = createCells(4, 1)
  setCell(cells, 0, 0, 0xdfff + 0.5)
  setCell(cells, 1, 0, 159.5)
  setCell(cells, 2, 0, Number.NaN)
  setCell(cells, 3, 0, 0x41)
  assert.equal(rowText(cells, 0), "���A")
  assert.deepEqual(Array.from(cells.chars.subarray(0, 4)), [0xfffd, 0xfffd, 0xfffd, 0x41])
})

test("a fill mends the wide characters it cuts at either edge of a wide row", () => {
  for (const width of [127, 198]) {
    const cells = createCells(202, 2)
    for (let row = 0; row < 2; row++) {
      write(cells, 1, row, "漢".repeat(100))
    }
    fill(cells, { x: 2, y: 0, columns: width, rows: 2 }, 7)
    for (let row = 0; row < 2; row++) {
      const start = row * 202
      assert.equal(cells.chars[start + 1], 0x20, `${width}: the head the fill cuts on the left`)
      assert.equal(cells.widths[start + 1], 1, `${width}: the head the fill cuts on the left`)
      for (let column = 2; column < 2 + width; column++) {
        assert.equal(cells.chars[start + column], 0x20, `${width}: ${row},${column} is a space`)
        assert.equal(cells.widths[start + column], 1, `${width}: ${row},${column} is one wide`)
        assert.equal(cells.styles[start + column], 7, `${width}: ${row},${column} has the style`)
      }
      for (let column = 0; column < 202; column++) {
        const wide = cells.widths[start + column]
        if (wide === 2) {
          assert.ok(column + 1 < 202, `${width}: ${row},${column} runs off the row`)
          assert.equal(cells.widths[start + column + 1], 0, `${width}: ${row},${column} is whole`)
        } else if (wide === 0) {
          assert.ok(column > 0, `${width}: ${row},${column} starts the row`)
          assert.equal(cells.widths[start + column - 1], 2, `${width}: ${row},${column} has a head`)
        }
      }
    }
  }
})

test("a screen too big to hold comes back empty instead of throwing", () => {
  const sizes: [number, number][] = [
    [0x7fffffff, 0x7fffffff],
    [0x7fffffff, 1],
    [4096, 4097],
    [16777217, 1],
  ]
  for (const [columns, rows] of sizes) {
    const cells = createCells(columns, rows)
    assert.equal(cells.columns, 0, `${columns}x${rows}`)
    assert.equal(cells.rows, 0, `${columns}x${rows}`)
    assert.equal(cells.chars.length, 0, `${columns}x${rows}`)
    assert.equal(cells.widths.length, 0, `${columns}x${rows}`)
  }
  const small = createCells(200, 60)
  assert.equal(small.chars.length, 12000, "a screen there is room for")
  small.chars[11999] = 0x41
  assert.equal(rowText(small, 59)[199], "A")
})

test("a row off the screen is empty, and a screen that can't be sized holds nothing", () => {
  const cells = createCells(3, 2)
  write(cells, 0, 0, "abc")
  assert.equal(rowText(cells, 0), "abc")
  for (const row of [-1, 2, 99, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(rowText(cells, row), "", `row ${row}`)
  }
  const sizes: [number, number][] = [
    [Number.NaN, 3],
    [3, Number.NaN],
    [Number.POSITIVE_INFINITY, 2],
    [2, Number.NEGATIVE_INFINITY],
    [-2, 4],
    [2.5, 3],
    [-1.5, -2],
  ]
  for (const [columns, rows] of sizes) {
    const sized = createCells(columns, rows)
    assert.ok(sized.columns >= 0 && sized.rows >= 0, `${columns}x${rows}`)
    assert.equal(sized.chars.length, sized.columns * sized.rows, `${columns}x${rows}`)
    assert.equal(sized.widths.length, sized.columns * sized.rows, `${columns}x${rows}`)
    assert.equal(sized.styles.length, sized.columns * sized.rows, `${columns}x${rows}`)
  }
})

test("a dither threshold off its range is held to it, and never brightens black", () => {
  const styles = createStyles()
  assert.equal(styles.rgb(0, 0, 100, 100), styles.rgb(0, 0, 1, 1), "a threshold above 1 is 1")
  assert.equal(styles.rgb(0, 0, -100, -100), styles.rgb(0, 0, 0, 0), "a threshold below 0 is 0")
  assert.equal(packedColor(styles.rgb(0, 0, -100, -100), false), 0, "black stays black")
  assert.notEqual(packedColor(styles.rgb(0, 0, 100, 100), false), 0xffffff, "black isn't white")
  assert.equal(packedColor(styles.rgb(0, 0, 100, 100), true), 0x080808, "the next level up")
  assert.equal(
    styles.rgb(0, 0, Number.NaN, Number.NaN),
    styles.rgb(0, 0, 0, 0),
    "no number is none",
  )
  for (let threshold = -3; threshold <= 3; threshold += 0.5) {
    const id = styles.rgb(0x123456, 0x654321, threshold, 1 - threshold)
    assert.ok(packedColor(id, false) <= 0xffffff, `foreground at ${threshold}`)
    assert.ok(packedColor(id, true) <= 0xffffff, `background at ${threshold}`)
    assert.notEqual(id & PACKED, 0, `packed at ${threshold}`)
  }
})

test("a color needs its #, and a link left empty is no link", () => {
  const styles = createStyles()
  assert.equal(styles.style({ fg: "#ff8800" }), styles.colors(0xff8800, -1))
  assert.equal(styles.style({ fg: "ff8800" as unknown as Color }), 0, "a color without its #")
  assert.equal(styles.style({ link: "\x1b\x07" }), 0, "a URL of control codes alone")
  assert.equal(
    styles.style({ link: "https://example.com/\x1b" }),
    styles.style({ link: "https://example.com/" }),
    "URLs that clean to the same text are one link",
  )
})
