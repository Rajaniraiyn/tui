import assert from "node:assert/strict"
import { test } from "node:test"
import {
  capturePointer,
  createDrag,
  createTestApp,
  definePrimitive,
  type Frame,
  type Key,
  type Mouse,
  releasePointer,
  text,
} from "../src/index.ts"

function mouseKey(
  action: Mouse["action"],
  x: number,
  y: number,
  button: Mouse["button"] = "left",
): Key {
  return {
    name: "mouse",
    text: "",
    base: "mouse",
    event: "press",
    ctrl: false,
    alt: false,
    shift: false,
    alone: true,
    mouse: { action, button, x, y },
  }
}

function escapeKey(): Key {
  return {
    name: "escape",
    text: "",
    base: "escape",
    event: "press",
    ctrl: false,
    alt: false,
    shift: false,
    alone: true,
  }
}

function fakeFrame() {
  const frame = { captureKey: null, pointerRoot: "", pointer: { x: -1, y: -1 } } as unknown as Frame
  return {
    frame,
    move(key: Key) {
      return (frame.captureKey?.(key) ?? 0) !== 0
    },
    capturing() {
      return frame.captureKey !== null
    },
  }
}

test("a press starts a drag and a release ends it", () => {
  const starts: string[] = []
  const moves: string[] = []
  const ends: string[] = []
  const run = fakeFrame()
  const drag = createDrag({
    onStart: () => {
      starts.push("start")
      return true
    },
    onMove: (sample) => moves.push(`${sample.dx},${sample.dy}`),
    onEnd: (_sample, canceled) => ends.push(String(canceled)),
  })
  assert.equal(drag.mouse(mouseKey("press", 2, 3), run.frame), true)
  assert.deepEqual(starts, ["start"])
  assert.equal(drag.isDragging(), true)
  run.move(mouseKey("drag", 5, 4))
  assert.deepEqual(moves, ["3,1"])
  run.move(mouseKey("release", 6, 4))
  assert.deepEqual(ends, ["false"])
  assert.equal(drag.isDragging(), false)
  assert.equal(run.capturing(), false, "a release releases the pointer")
})

test("a threshold delays the start and the moves until it is passed", () => {
  const starts: string[] = []
  const moves: string[] = []
  const run = fakeFrame()
  const drag = createDrag({
    threshold: 2,
    onStart: () => {
      starts.push("start")
    },
    onMove: (sample) => moves.push(`${sample.dx},${sample.dy}`),
  })
  drag.mouse(mouseKey("press", 0, 0), run.frame)
  assert.deepEqual(starts, [])
  run.move(mouseKey("drag", 1, 0))
  assert.deepEqual(starts, [])
  run.move(mouseKey("drag", 2, 0))
  assert.deepEqual(starts, ["start"])
  assert.deepEqual(moves, ["2,0"])
  run.move(mouseKey("drag", 4, 1))
  assert.deepEqual(moves, ["2,0", "4,1"])
})

test("a refused start ends the drag canceled", () => {
  const ended: boolean[] = []
  const run = fakeFrame()
  const drag = createDrag({
    onStart: () => false,
    onMove: () => {},
    onEnd: (_sample, canceled) => ended.push(canceled),
  })
  drag.mouse(mouseKey("press", 1, 1), run.frame)
  assert.deepEqual(ended, [true])
  assert.equal(drag.isDragging(), false)
  assert.equal(run.capturing(), false, "a refused start releases the pointer")
})

test("Escape cancels through pointer capture, and cancel ends an active drag", () => {
  const ended: boolean[] = []
  const run = fakeFrame()
  const drag = createDrag({
    cancelOnEscape: true,
    onMove: () => {},
    onEnd: (_sample, canceled) => ended.push(canceled),
  })
  drag.mouse(mouseKey("press", 0, 0), run.frame)
  assert.equal(run.capturing(), true)
  run.move(escapeKey())
  assert.deepEqual(ended, [true])
  assert.equal(run.capturing(), false, "Escape releases the pointer")
  const second = fakeFrame()
  const other = createDrag({ onMove: () => {}, onEnd: (_sample, canceled) => ended.push(canceled) })
  other.mouse(mouseKey("press", 0, 0), second.frame)
  other.cancel()
  assert.deepEqual(ended, [true, true])
  assert.equal(second.capturing(), false)
})

test("a second capture cancels the one it replaces, once, and keeps its own", () => {
  const run = fakeFrame()
  const canceled: string[] = []
  const taken: string[] = []
  capturePointer(
    run.frame,
    () => {
      taken.push("first")
      return true
    },
    {
      onCancel: () => {
        canceled.push("first")
        run.frame.releasePointer?.()
      },
    },
  )
  capturePointer(
    run.frame,
    () => {
      taken.push("second")
      return true
    },
    { onCancel: () => canceled.push("second") },
  )
  assert.deepEqual(canceled, ["first"])
  assert.equal(run.capturing(), true)
  assert.equal(run.move(mouseKey("drag", 1, 1)), true)
  assert.deepEqual(taken, ["second"])
  assert.equal(run.move(mouseKey("release", 1, 1)), true)
  assert.deepEqual(canceled, ["first"])
  assert.equal(run.capturing(), false)
  run.frame.releasePointer?.()
  assert.deepEqual(canceled, ["first"])
})

test("a second drag cancels the first, which can start again after the second ends", () => {
  const run = fakeFrame()
  const ended: string[] = []
  const first = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => ended.push(`first ${canceled}`),
  })
  const second = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => ended.push(`second ${canceled}`),
  })
  assert.equal(first.mouse(mouseKey("press", 1, 1), run.frame), true)
  assert.equal(first.isDragging(), true)
  assert.equal(second.mouse(mouseKey("press", 2, 2), run.frame), true)
  assert.equal(first.isDragging(), false)
  assert.deepEqual(ended, ["first true"])
  assert.equal(second.isDragging(), true)
  assert.equal(run.move(mouseKey("drag", 3, 3)), true)
  assert.equal(second.isDragging(), true)
  assert.equal(run.move(mouseKey("release", 3, 3)), true)
  assert.deepEqual(ended, ["first true", "second false"])
  assert.equal(run.capturing(), false)
  assert.equal(first.mouse(mouseKey("press", 4, 4), run.frame), true)
  assert.equal(first.isDragging(), true)
  assert.equal(run.move(mouseKey("release", 4, 4)), true)
  assert.deepEqual(ended, ["first true", "second false", "first false"])
  assert.equal(first.isDragging(), false)
})

test("a drag started while another drag is replaced is canceled before the replacement owns", () => {
  const run = fakeFrame()
  const ended: string[] = []
  const third = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => ended.push(`third ${canceled}`),
  })
  const first = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => {
      ended.push(`first ${canceled}`)
      third.mouse(mouseKey("press", 5, 5), run.frame)
    },
  })
  const second = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => ended.push(`second ${canceled}`),
  })
  assert.equal(first.mouse(mouseKey("press", 1, 1), run.frame), true)
  assert.equal(second.mouse(mouseKey("press", 2, 2), run.frame), true)
  assert.equal(first.isDragging(), false)
  assert.equal(third.isDragging(), false)
  assert.equal(second.isDragging(), true)
  assert.deepEqual(ended, ["first true", "third true"])
  assert.equal(run.capturing(), true)
  assert.equal(run.move(mouseKey("drag", 3, 3)), true)
  assert.equal(run.move(mouseKey("release", 3, 3)), true)
  assert.deepEqual(ended, ["first true", "third true", "second false"])
  assert.equal(run.capturing(), false)
})

test("a drag started from onEnd keeps the capture it installs", () => {
  const run = fakeFrame()
  const moves: string[] = []
  const ended: string[] = []
  const second = createDrag({
    onMove: (sample) => moves.push(`second ${sample.dx}`),
    onEnd: (_sample, canceled) => ended.push(`second ${canceled}`),
  })
  const first = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => {
      ended.push(`first ${canceled}`)
      second.mouse(mouseKey("press", 5, 5), run.frame)
    },
  })
  assert.equal(first.mouse(mouseKey("press", 1, 1), run.frame), true)
  assert.equal(run.move(mouseKey("release", 2, 2)), true)
  assert.deepEqual(ended, ["first false"])
  assert.equal(second.isDragging(), true)
  assert.equal(run.capturing(), true)
  assert.equal(run.move(mouseKey("drag", 6, 5)), true)
  assert.deepEqual(moves, ["second 1"])
  assert.equal(run.move(mouseKey("release", 6, 5)), true)
  assert.deepEqual(ended, ["first false", "second false"])
  assert.equal(run.capturing(), false)
})

test("a self-recapturing onCancel stops at the replacement cap", () => {
  const run = fakeFrame()
  const seen: string[] = []
  let replacements = 0
  let refused: boolean | undefined
  const recapture = () => {
    replacements++
    refused = capturePointer(run.frame, () => true, { onCancel: recapture })
  }
  recapture()
  capturePointer(
    run.frame,
    () => {
      seen.push("new")
      return true
    },
    { onCancel: () => seen.push("unexpected cancel") },
  )
  assert.equal(replacements, 9)
  assert.equal(refused, false)
  assert.equal(run.capturing(), true)
  assert.equal(run.move(mouseKey("drag", 1, 1)), true)
  assert.deepEqual(seen, ["new"])
  assert.equal(run.move(mouseKey("release", 1, 1)), true)
  assert.equal(run.capturing(), false)
})

test("a drag canceled during replacement leaves no capture handler", () => {
  const run = fakeFrame()
  const ended: string[] = []
  const seen: string[] = []
  const second = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => ended.push(`second ${canceled}`),
  })
  capturePointer(run.frame, () => true, {
    onCancel: () => {
      second.cancel()
      capturePointer(run.frame, () => {
        seen.push("third")
        return true
      })
    },
  })
  assert.equal(second.mouse(mouseKey("press", 1, 1), run.frame), false)
  assert.equal(second.isDragging(), false)
  assert.deepEqual(ended, ["second true"])
  assert.equal(run.capturing(), false)
  assert.equal(run.move(mouseKey("drag", 2, 2)), false)
  assert.deepEqual(seen, [])
})

test("a self-recapturing drag stops at the replacement cap", () => {
  const run = fakeFrame()
  let ended = 0
  const a = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => {
      ended++
      if (canceled) {
        a.mouse(mouseKey("press", 1, 1), run.frame)
      }
    },
  })
  const b = createDrag({ onMove: () => {}, onEnd: () => {} })
  assert.equal(a.mouse(mouseKey("press", 1, 1), run.frame), true)
  assert.equal(b.mouse(mouseKey("press", 2, 2), run.frame), true)
  assert.equal(ended, 8)
  assert.equal(a.isDragging(), false)
  assert.equal(b.isDragging(), true)
  assert.equal(run.capturing(), true)
  assert.equal(run.move(mouseKey("drag", 3, 3)), true)
  assert.equal(run.move(mouseKey("release", 3, 3)), true)
  assert.equal(b.isDragging(), false)
  assert.equal(run.capturing(), false)
})

test("a drag released by the frame does not release its successor", () => {
  const run = fakeFrame()
  const ended: string[] = []
  const second = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => ended.push(`second ${canceled}`),
  })
  const first = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => ended.push(`first ${canceled}`),
  })
  assert.equal(first.mouse(mouseKey("press", 1, 1), run.frame), true)
  releasePointer(run.frame)
  assert.equal(run.capturing(), false)
  assert.equal(second.mouse(mouseKey("press", 2, 2), run.frame), true)
  assert.equal(second.isDragging(), true)
  first.cancel()
  assert.equal(first.isDragging(), false)
  assert.equal(second.isDragging(), true)
  assert.equal(run.capturing(), true)
  assert.deepEqual(ended, ["first true"])
  assert.equal(run.move(mouseKey("drag", 3, 3)), true)
  assert.equal(run.move(mouseKey("release", 3, 3)), true)
  assert.deepEqual(ended, ["first true", "second false"])
  assert.equal(run.capturing(), false)
})

test("a cancel from onEnd does not release the capture it started first", () => {
  const run = fakeFrame()
  const ended: string[] = []
  const c = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => ended.push(`c ${canceled}`),
  })
  const b = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => ended.push(`b ${canceled}`),
  })
  const a = createDrag({
    onMove: () => {},
    onEnd: (_sample, canceled) => {
      ended.push(`a ${canceled}`)
      c.mouse(mouseKey("press", 5, 5), run.frame)
      b.cancel()
    },
  })
  assert.equal(a.mouse(mouseKey("press", 1, 1), run.frame), true)
  assert.equal(b.mouse(mouseKey("press", 2, 2), run.frame), false)
  assert.deepEqual(ended, ["a true", "b true", "c true"])
  assert.equal(a.isDragging(), false)
  assert.equal(b.isDragging(), false)
  assert.equal(c.isDragging(), false)
  assert.equal(run.capturing(), false)
  assert.equal(run.move(mouseKey("drag", 3, 3)), false)
})

test("a non-left press, a wheel, or a second press is not a drag", () => {
  const run = fakeFrame()
  const drag = createDrag({ onMove: () => {} })
  assert.equal(drag.mouse(mouseKey("press", 0, 0, "right"), run.frame), false)
  assert.equal(drag.mouse(mouseKey("scroll-down", 0, 0, "none"), run.frame), false)
  assert.equal(drag.mouse(mouseKey("press", 0, 0), run.frame), true)
  assert.equal(drag.mouse(mouseKey("press", 1, 0), run.frame), false)
})

test("a primitive can wire createDrag into a part's mouse handler", () => {
  const moves: string[] = []
  const DragBox = definePrimitive({
    name: "drag-box",
    state: () => ({}),
    api: () => ({
      drag: createDrag({
        onMove: (sample) => moves.push(`${sample.dx},${sample.dy}`),
      }),
    }),
    slots: (slot, Root) => {
      const Content = slot("content", {
        focusable: true,
        mouse: (key, part) => part.api.drag.mouse(key, part.frame),
        draw: (part) => text(part.frame, part.rect.x, part.rect.y, "drag"),
      })
      return { Root, Content }
    },
  })
  const app = createTestApp({
    mouse: true,
    columns: 20,
    rows: 2,
    view: (frame) =>
      DragBox.Root(frame, { id: "box" }, (root) => DragBox.Content(root, frame.rect)),
  })
  app.input("\x1b[<0;3;2M")
  app.input("\x1b[<32;6;2M")
  app.input("\x1b[<0;6;2m")
  assert.deepEqual(moves, ["3,0"])
})
