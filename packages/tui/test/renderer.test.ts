import assert from "node:assert/strict"
import { test } from "node:test"
import {
  colorDepthOf,
  createCamera,
  createCells,
  createMarkdown,
  createRenderer,
  createSprite,
  createStyles,
  createTilemap,
  drawSprite,
  drawTilemap,
  type Frame,
  rowText,
  setCell,
  setCluster,
  write,
} from "../src/index.ts"

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString("utf8")

test("the first frame draws everything; the next only what changed", () => {
  const styles = createStyles()
  const renderer = createRenderer(styles)
  const cells = createCells(20, 3)
  write(cells, 0, 0, "hello")
  const first = text(renderer.render(cells))
  assert.match(first, /\x1b\[2J/)
  assert.match(first, /hello/)
  write(cells, 0, 0, "jello")
  const second = text(renderer.render(cells))
  assert.doesNotMatch(second, /\x1b\[2J/)
  assert.match(second, /\x1b\[1;1H/)
  assert.ok(second.includes("j") && !second.includes("ello"), second)
  assert.equal(text(renderer.render(cells)), "\x1b[?2026h\x1b[?25l\x1b[?2026l", "nothing changed")
})

test("the cursor's shape is written when it changes, and given back on leave", () => {
  const renderer = createRenderer(createStyles())
  const cells = createCells(10, 3)
  write(cells, 0, 0, "hi")
  const cursor = { x: 2, y: 0, shape: "bar" as const }
  assert.match(text(renderer.shapeBytes(cursor)), /\x1b\[5 q/, "a bar is DECSCUSR 5")
  assert.equal(text(renderer.shapeBytes(cursor)), "", "an unchanged shape writes nothing")
  assert.match(
    text(renderer.shapeBytes({ x: 2, y: 0, shape: "block", blink: false })),
    /\x1b\[2 q/,
    "a steady block is DECSCUSR 2",
  )
  assert.match(
    text(renderer.shapeBytes({ x: 2, y: 0 })),
    /\x1b\[0 q/,
    "a shape the view stopped asking for goes back",
  )
  assert.match(
    text(renderer.shapeBytes({ x: 2, y: 0, shape: "underline" })),
    /\x1b\[3 q/,
    "an underline is DECSCUSR 3",
  )
  assert.doesNotMatch(
    text(renderer.render(cells, { x: 2, y: 0, shape: "underline" })),
    /\x1b\[[0-9]+ q/,
    "a frame's own bytes carry no shape",
  )
  assert.match(text(renderer.leave()), /\x1b\[0 q/, "leaving gives the shape back")
})

test("the shape's bytes are intact after the frame that follows them", () => {
  const renderer = createRenderer(createStyles())
  const cells = createCells(10, 3)
  write(cells, 0, 0, "hi")
  const cursor = { x: 2, y: 0, shape: "bar" as const }
  const shape = renderer.shapeBytes(cursor)
  renderer.render(cells, cursor)
  assert.equal(text(shape), "\x1b[5 q", "a frame reuses its own buffer, never the shape's")
  const first = renderer.shapeBytes({ x: 2, y: 0, shape: "underline" })
  renderer.shapeBytes({ x: 2, y: 0, shape: "block" })
  assert.equal(text(first), "\x1b[3 q", "a later change leaves the bytes before it alone")
})

test("a hidden cursor keeps its shape for when it shows again", () => {
  const renderer = createRenderer(createStyles())
  const cells = createCells(10, 3)
  write(cells, 0, 0, "hi")
  assert.match(text(renderer.shapeBytes({ x: 2, y: 0, shape: "bar" })), /\x1b\[5 q/)
  assert.equal(text(renderer.shapeBytes(null)), "", "a hidden cursor writes no shape")
  assert.equal(
    text(renderer.shapeBytes({ x: 2, y: 0, shape: "bar" })),
    "",
    "the bar is still the shape it wrote",
  )
})

test("a renderer that never set a shape writes none on leave", () => {
  const renderer = createRenderer(createStyles())
  const cells = createCells(10, 2)
  write(cells, 0, 0, "hi")
  renderer.shapeBytes({ x: 0, y: 0 })
  renderer.render(cells, { x: 0, y: 0 })
  assert.doesNotMatch(text(renderer.leave()), /\x1b\[[0-9]+ q/)
})

test("styles are written where they change, in the depth the terminal has", () => {
  const styles = createStyles()
  const accent = styles.style({ fg: "#ff0000", bold: true })
  assert.equal(styles.style({ fg: "#ff0000", bold: true }), accent, "a style is kept once")
  const cells = createCells(6, 1)
  write(cells, 0, 0, "ab", accent)
  write(cells, 2, 0, "cd")
  assert.match(text(createRenderer(styles).render(cells)), /\x1b\[0;1;38;2;255;0;0mab\x1b\[0mcd/)
  assert.match(
    text(createRenderer(styles, { colors: "256" }).render(cells)),
    /\x1b\[0;1;38;5;196mab/,
  )
  assert.match(text(createRenderer(styles, { colors: "16" }).render(cells)), /\x1b\[0;1;91mab/)
  assert.match(text(createRenderer(styles, { colors: "none" }).render(cells)), /\x1b\[0;1mab/)
  assert.equal(colorDepthOf({ NO_COLOR: "1", COLORTERM: "truecolor" }), "none")
  assert.equal(colorDepthOf({ TERM: "xterm-256color" }), "256")
})

test("a changed wide character is drawn whole, and the cursor goes where asked", () => {
  const renderer = createRenderer(createStyles())
  const cells = createCells(6, 2)
  write(cells, 0, 0, "漢字")
  renderer.render(cells)
  // Over the second half of 漢 and the first of 字: both are broken, and the row is redrawn.
  write(cells, 1, 0, "字")
  const output = text(renderer.render(cells, { x: 3, y: 1 }))
  // The space after 字 gets a move of its own: the terminal's width for a wide cell isn't
  // trusted.
  assert.match(output, /\x1b\[1;1H 字\x1b\[1;4H /)
  assert.match(output, /\x1b\[2;4H\x1b\[\?25h/)
})

test("a cell after a wide one or a cluster is placed with a move, not after it", () => {
  const renderer = createRenderer(createStyles())
  const before = createCells(14, 1)
  write(before, 0, 0, "xx|before")
  renderer.render(before)
  // A terminal may draw a wide cell or a cluster in another width than tui measured, so what
  // follows it is placed by its column instead of after it.
  const wide = createCells(14, 1)
  write(wide, 0, 0, "漢|x")
  assert.match(text(renderer.render(wide)), /\x1b\[1;1H漢\x1b\[1;3H\|x/)
  renderer.render(before)
  const joined = createCells(14, 1)
  write(joined, 0, 0, "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}|third")
  assert.match(
    text(renderer.render(joined)),
    /\x1b\[1;1H\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\x1b\[1;3H\|third/u,
  )
})

test("inline, a frame that ends on a wide cell counts the lines it wrapped", () => {
  const renderer = createRenderer(createStyles(), { inline: true })
  const cells = createCells(12, 2)
  write(cells, 0, 0, "abc")
  write(cells, 0, 1, "abcdef漢")
  renderer.render(cells)
  // The cursor is after 漢, 8 columns into the second row. At 6 columns that row takes two lines,
  // so the frame starts two rows up: counting from a lost column would start it one row up.
  renderer.resize(6)
  const next = createCells(6, 2)
  write(next, 0, 0, "new")
  assert.match(
    text(renderer.render(next)),
    /^\x1b\[\?2026h\x1b\[\?25l\x1b\[2A\x1b\[1G\x1b\[0m\x1b\[J/,
  )
})

test("inline, a frame moves only relative to where it starts, and leaves its lines when it ends", () => {
  const styles = createStyles()
  const renderer = createRenderer(styles, { inline: true })
  const cells = createCells(10, 3)
  write(cells, 0, 0, "one")
  write(cells, 0, 1, "two")
  const first = text(renderer.render(cells))
  assert.doesNotMatch(first, /\x1b\[2J|\x1b\[\d+;\d+H/, "no screen clear or absolute moves")
  assert.ok(first.includes("\x1b[1G\x1b[0m\x1b[J\n\n\x1b[2A"), "makes room for its rows")
  // A cleared screen's blank cells are left as they are, so the cursor is after "two".
  write(cells, 0, 0, "ONE")
  assert.match(text(renderer.render(cells)), /\x1b\[1A\x1b\[1GONE/)
  write(cells, 0, 2, "six")
  assert.match(text(renderer.render(cells)), /\x1b\[2B\x1b\[1Gsix/)
  write(cells, 0, 2, "   ")
  // The last row is blank again: the cursor ends under "two", and below it is cleared.
  renderer.render(cells)
  const end = text(renderer.leave())
  assert.match(end, /\x1b\[1A\x1b\[1G\x1b\[0m\r\n\x1b\[0m\x1b\[J\x1b\[\?25h$/)
})

test("characters of several code points are drawn as text, and redrawn when they change", () => {
  const styles = createStyles()
  const renderer = createRenderer(styles)
  const cells = createCells(10, 1)
  const draw = (line: string) => {
    cells.clusters.length = 0
    cells.chars.fill(0x20)
    cells.widths.fill(1)
    write(cells, 0, 0, line)
    return text(renderer.render(cells))
  }
  const first = draw("👍🏽 é")
  assert.ok(first.includes("👍🏽") && first.includes("e\u0301"), JSON.stringify(first))
  // The same cluster indexes, holding each other's text now.
  const swapped = draw("é 👍🏽")
  assert.ok(swapped.includes("é") && swapped.includes("👍🏽"), JSON.stringify(swapped))
  assert.doesNotMatch(swapped, /[\x00-\x08]/)
})

test("inline, a narrower terminal's rewrapped lines are counted to find where the frame starts", () => {
  const renderer = createRenderer(createStyles(), { inline: true })
  const cells = createCells(10, 3)
  write(cells, 0, 0, "0123456789")
  write(cells, 0, 1, "abc")
  write(cells, 0, 2, "xyz")
  renderer.render(cells)
  // The cursor is after "xyz", two rows under the first. At 4 columns, the first row takes
  // three rows, so the frame starts four rows up.
  renderer.resize(4)
  const next = createCells(4, 3)
  write(next, 0, 0, "new")
  assert.match(
    text(renderer.render(next)),
    /^\x1b\[\?2026h\x1b\[\?25l\x1b\[4A\x1b\[1G\x1b\[0m\x1b\[J/,
  )
})

test("a link opens where its style starts and ends where it stops, and at the frame's end", () => {
  const styles = createStyles()
  const renderer = createRenderer(styles)
  const cells = createCells(12, 2)
  const linked = styles.style({ underline: true, link: "https://example.com/\x1b]bad\x07" })
  write(cells, 0, 0, "see ")
  write(cells, 4, 0, "docs", linked)
  write(cells, 8, 0, " ok")
  write(cells, 0, 1, "more", linked)
  const output = new TextDecoder().decode(renderer.render(cells))
  // Control characters in the URL are left out, so they can't end its sequence early.
  assert.ok(output.includes("\x1b]8;;https://example.com/]bad\x1b\\docs"))
  assert.ok(output.includes("docs\x1b[1;10H\x1b[0m\x1b]8;;\x1b\\ok"))
  assert.ok(output.endsWith("more\x1b]8;;\x1b\\\x1b[?2026l"))
  // The next frame opens it again where it's drawn.
  write(cells, 0, 1, "MORE", linked)
  assert.ok(
    new TextDecoder()
      .decode(renderer.render(cells))
      .includes("\x1b]8;;https://example.com/]bad\x1b\\"),
  )
})

test("control codes in cells, sprites, and tilemaps never reach the terminal", () => {
  const styles = createStyles()
  const cells = createCells(12, 3)
  // What a terminal reads as a clipboard write (OSC 52), from untrusted art and map data.
  const attack = "\x1b]52;c;aGk=\x07"
  for (const [x, char] of Array.from(attack).entries()) {
    setCell(cells, x, 0, char.codePointAt(0) ?? 0)
  }
  setCluster(cells, 0, 1, "a\x1b")
  const sprite = createSprite([attack.slice(0, 6)])
  const map = createTilemap([attack.slice(0, 6)], {})
  const frame = { cells, styles, rect: { x: 0, y: 0, columns: 12, rows: 3 } } as unknown as Frame
  drawSprite(frame, sprite, 6, 1)
  drawTilemap(frame, map, { x: 0, y: 2, columns: 6, rows: 1 }, createCamera())
  const drawn = text(createRenderer(styles).render(cells))
  // The renderer's own sequences are all CSI (ESC [); no other ESC, and no BEL or C1 code, is left.
  assert.doesNotMatch(drawn.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ""), /[\x00-\x08\x0b-\x1f\x7f-\x9f]/)
  assert.equal(rowText(cells, 0).slice(0, 2), "␛]")
  assert.equal(rowText(cells, 1)[0], "�")
})

test("a style table that fills leaves the caches of styles asking again", () => {
  const styles = createStyles()
  const markdown = createMarkdown(styles)
  const sprite = createSprite(["x"], { x: { char: "\u2588", fg: "#ff0000" } })
  const cells = createCells(8, 1)
  const frame = { cells, styles, rect: { x: 0, y: 0, columns: 8, rows: 1 } } as unknown as Frame
  const draw = () => {
    const lines = markdown.lines("**bold** and `code`", 20)
    drawSprite(frame, sprite, 0, 0)
    return { bold: lines[0]?.[0]?.style ?? -1, sprite: cells.styles[0] ?? 0 }
  }
  const first = draw()
  assert.equal(first.bold, styles.style({ bold: true }))
  assert.equal(first.sprite, styles.style({ fg: "#ff0000" }))
  const started = styles.generation()
  // Fill the tables so every id from before them is gone.
  for (let index = 0; index < 1_000_000 && styles.generation() === started; index++) {
    styles.style({ fg: `#${(index & 0xffffff).toString(16).padStart(6, "0")}`, italic: true })
  }
  assert.ok(styles.generation() > started, "it starts a new generation when it fills")
  const again = draw()
  assert.equal(again.bold, styles.style({ bold: true }), "the markdown asks again")
  assert.equal(again.sprite, styles.style({ fg: "#ff0000" }), "the sprite asks again")
})

test("a style table that fills starts over, and the next frame is drawn whole", () => {
  const styles = createStyles()
  const renderer = createRenderer(styles)
  const cells = createCells(12, 1)
  const red = styles.style({ fg: "#ff0000", bold: true })
  write(cells, 0, 0, "hello", red)
  renderer.render(cells)
  const started = styles.generation()
  assert.equal(started, 0)
  // An app that draws content in ever-new colors: the table keeps only what it can hold.
  for (let index = 0; index < 1_000_000 && styles.generation() === started; index++) {
    styles.style({ fg: `#${(index & 0xffffff).toString(16).padStart(6, "0")}`, bold: true })
  }
  assert.ok(styles.generation() > started, "it starts a new generation when it fills")
  assert.ok(styles.foregrounds.length < 200_000, "and holds only what it fits")
  // The cells hold ids of the table before the one that's there now: no cell is read, and the
  // whole screen is drawn.
  assert.match(text(renderer.render(cells)), /\x1b\[2J/)
  // A style asked for again is still the same style.
  const again = styles.style({ fg: "#ff0000", bold: true })
  assert.equal(styles.style({ fg: "#ff0000", bold: true }), again)
  assert.notEqual(styles.style({ fg: "#0000ff", bold: true }), again)
  assert.equal(again, styles.style({ fg: "#ff0000", bold: true }))
})
