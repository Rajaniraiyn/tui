import assert from "node:assert/strict"
import { test } from "node:test"
import {
  controllable,
  createScroll,
  createTestApp,
  type Key,
  type KeyName,
  type MouseAction,
  type PrimitiveContext,
  type ScrollAnchor,
  type ScrollOptions,
  ScrollArea,
} from "../src/index.ts"
import {
  createScrollState,
  SCROLL_IGNORED,
  SCROLL_MOVED,
  SCROLL_REQUESTED,
  SCROLL_VETOED,
  scrollConsumed,
} from "../src/behaviors/scroll.ts"

function key(
  name: KeyName,
  extra: { text?: string; ctrl?: boolean; alt?: boolean; shift?: boolean } = {},
): Key {
  const text = extra.text ?? ""
  return {
    name,
    text,
    base: name === "char" ? text : name,
    event: "press",
    ctrl: extra.ctrl === true,
    alt: extra.alt === true,
    shift: extra.shift === true,
    alone: true,
  }
}

function wheel(action: MouseAction): Key {
  return {
    name: "mouse",
    text: "",
    base: "mouse",
    event: "press",
    ctrl: false,
    alt: false,
    shift: false,
    alone: true,
    mouse: { action, button: "none", x: 0, y: 0 },
  }
}

/** An offset the caller holds, as a plain app or a component's state does. */
function held(initial = 0) {
  let value = initial
  const writes: number[] = []
  return {
    offset: {
      get: () => value,
      set: (next: number) => {
        const changed = next !== value
        value = next
        writes.push(next)
        return changed
      },
    },
    value: () => value,
    writes,
  }
}

/** An offset a controlled component holds: each change is heard before it lands. */
function owned(row: number, cancel: boolean, answer?: number) {
  const given: { offset?: number } = { offset: row }
  const context = {
    id: "log",
    props: () => given,
    redraw: () => {},
  } as unknown as PrimitiveContext<{ offset?: number }>
  const changes: { next: number; reason: string }[] = []
  const offset = controllable(
    context,
    "offset",
    (props) => props.offset,
    row,
    (_props, next, details) => {
      changes.push({ next, reason: details.reason })
      if (cancel) {
        details.cancel()
      }
      if (answer !== undefined) {
        given.offset = answer
      }
    },
  )
  return { offset, changes }
}

/** A reproducible stream of numbers in [0, 1), so a failure replays from its seed. */
function random(seed: number) {
  let value = (seed * 2654435761) >>> 0
  return () => {
    value = (value + 0x6d2b79f5) >>> 0
    let mixed = value
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

/** One number below `most` from a stream. */
function below(stream: () => number, most: number) {
  return Math.floor(stream() * most)
}

type Answer = "echo" | "hold" | "veto"

/** An offset a controlled owner holds, and how it answers each request: echo, hold or veto. */
function controlled(row: number) {
  const given: { offset?: number } = { offset: row }
  const context = {
    id: "log",
    props: () => given,
    redraw: () => {},
  } as unknown as PrimitiveContext<{ offset?: number }>
  let mode: Answer = "echo"
  let asked = row
  const offset = controllable(
    context,
    "offset",
    (props) => props.offset,
    row,
    (_props, value, details) => {
      asked = value
      if (mode === "veto") {
        details.cancel()
        return
      }
      if (mode === "echo") {
        given.offset = value
      }
    },
  )
  return {
    offset,
    answer(next: Answer) {
      mode = next
    },
    pass() {
      given.offset = asked
    },
    asked: () => asked,
  }
}

/** A view and the outcome of its last attempt, for the transition itself. */
function tracked(options: ScrollOptions) {
  const scroll = createScrollState(options)
  return { ...scroll.view, lastOutcome: scroll.lastOutcome }
}

/** The row a `ScrollArea` drew first, from a screen of `row N` lines. */
function firstRow(screen: readonly string[]) {
  const found = (screen[0] ?? "").match(/row (\d+)/)
  return found === null ? -1 : Number(found[1])
}

/** The screen without the scroll bar a `ScrollArea` draws in its last column. */
function plain(screen: readonly string[]) {
  return screen.map((line) => line.replace(/[│┃]$/, "").trimEnd())
}

test("a view settles its offset and clamps it to the content", () => {
  let total = 20
  const state = held()
  const scroll = createScroll({ total: () => total, offset: state.offset })
  assert.equal(scroll.settle(4), 0)
  assert.equal(scroll.scrollToEnd(), true)
  assert.equal(scroll.offset(), 16)
  assert.equal(scroll.isAtEnd(), true)
  assert.equal(scroll.isAtStart(), false)
  total = 10
  assert.equal(scroll.settle(4), 6)
  assert.equal(scroll.offset(), 6)
  assert.equal(scroll.scrollToStart(), true)
  assert.equal(scroll.offset(), 0)
  assert.equal(scroll.scrollToStart(), false)
})

test("stickToEnd follows new rows while the view is at the end", () => {
  let total = 20
  const state = held()
  const scroll = createScroll({
    total: () => total,
    offset: state.offset,
    stickToEnd: () => true,
  })
  assert.equal(scroll.settle(4), 16)
  total = 25
  assert.equal(scroll.settle(4), 21)
  assert.equal(scroll.scrollTo(10), true)
  total = 30
  assert.equal(scroll.settle(4), 10, "scrolling up stops following")
  assert.equal(scroll.scrollToEnd(), true)
  total = 35
  assert.equal(scroll.settle(4), 31)
})

test("scrolling away from the end reports the row stickToEnd drew", () => {
  let value = 0
  const writes: { next: number; reason: string }[] = []
  const scroll = createScroll({
    total: () => 20,
    offset: {
      get: () => value,
      set: (next, reason) => {
        const changed = next !== value
        value = next
        writes.push({ next, reason })
        return changed
      },
    },
    stickToEnd: () => true,
  })
  assert.equal(scroll.settle(5), 15, "the end is drawn without storing it")
  assert.deepEqual(writes, [])
  assert.equal(scroll.scrollToStart(), true)
  assert.deepEqual(writes, [{ next: 0, reason: "imperative" }])
  assert.equal(scroll.offset(), 0)
  assert.equal(scroll.settle(5), 0, "the view stays at the start")
  assert.equal(scroll.keys(key("home")), false)
  assert.deepEqual(
    writes,
    [{ next: 0, reason: "imperative" }],
    "a key at the start reports nothing",
  )
})

test("scrollToStart takes the row stickToEnd drew when its owner accepts it", () => {
  const owner = owned(0, false)
  const scroll = createScroll({
    total: () => 20,
    offset: owner.offset,
    stickToEnd: () => true,
  })
  assert.equal(scroll.settle(5), 15, "the end is drawn without storing it")
  assert.equal(scroll.scrollToStart(), true, "the drawn row moves though the stored row didn't")
  assert.deepEqual(owner.changes, [{ next: 0, reason: "imperative" }])
  assert.equal(scroll.offset(), 0)
})

test("a vetoed scrollToStart leaves the row stickToEnd drew in view", () => {
  const owner = owned(0, true)
  const scroll = createScroll({
    total: () => 20,
    offset: owner.offset,
    stickToEnd: () => true,
  })
  assert.equal(scroll.settle(5), 15, "the end is drawn without storing it")
  assert.equal(scroll.scrollToStart(), false, "the owner canceled the change")
  assert.deepEqual(owner.changes, [{ next: 0, reason: "imperative" }], "the veto is heard once")
  assert.equal(owner.offset.get(), 0)
  assert.equal(scroll.offset(), 15, "the view stays where it was drawn")
})

test("scrollToStart follows the row its owner answers with", () => {
  const owner = owned(0, false, 2)
  const scroll = createScroll({
    total: () => 20,
    offset: owner.offset,
    stickToEnd: () => true,
  })
  assert.equal(scroll.settle(5), 15, "the end is drawn without storing it")
  assert.equal(scroll.scrollToStart(), true)
  assert.deepEqual(owner.changes, [{ next: 0, reason: "imperative" }])
  assert.equal(owner.offset.get(), 2)
  assert.equal(scroll.offset(), 2, "the view shows the owner's row, not the one asked for")
  assert.equal(scroll.settle(5), 2, "settling keeps the owner's row")
})

test("reveal and scrollToIndex show an item", () => {
  const state = held()
  const scroll = createScroll({ total: () => 100, offset: state.offset })
  assert.equal(scroll.settle(5), 0)
  assert.equal(scroll.scrollToIndex(3), 0)
  assert.equal(scroll.scrollToIndex(90), 86)
  assert.equal(scroll.scrollToIndex(99), 95)
  scroll.reveal(50)
  assert.equal(scroll.settle(5), 50)
  scroll.reveal(10)
  assert.equal(scroll.settle(5), 10)
  scroll.reveal(-1)
  assert.equal(scroll.settle(5), 10)
})

test("the keys scroll by a row, a page, and to the ends", () => {
  const state = held()
  const scroll = createScroll({ total: () => 30, offset: state.offset })
  scroll.settle(5)
  assert.equal(scroll.keys(key("down")), true)
  assert.equal(scroll.offset(), 1)
  assert.equal(scroll.keys(key("end")), true)
  assert.equal(scroll.offset(), 25)
  assert.equal(scroll.keys(key("end")), false)
  assert.equal(scroll.keys(key("home")), true)
  assert.equal(scroll.offset(), 0)
  assert.equal(scroll.keys(key("pagedown")), true)
  assert.equal(scroll.offset(), 4)
  assert.equal(scroll.keys(key("char", { text: "x" })), false)
})

test("the wheel scrolls by its step and bubbles at an end", () => {
  const state = held()
  const scroll = createScroll({ total: () => 30, offset: state.offset })
  scroll.settle(5)
  assert.equal(scroll.wheel(wheel("scroll-down"), 3), true)
  assert.equal(scroll.offset(), 3)
  assert.equal(scroll.wheel(wheel("scroll-up"), 3), true)
  assert.equal(scroll.offset(), 0)
  assert.equal(scroll.wheel(wheel("scroll-up"), 3), false)
  assert.equal(scroll.wheel(wheel("scroll-left"), 3), false)
  scroll.scrollToEnd()
  assert.equal(scroll.wheel(wheel("scroll-down"), 3), false)
})

test("the wheel as arrows moves one row and its own step wins", () => {
  const state = held()
  const scroll = createScroll({
    total: () => 30,
    offset: state.offset,
    wheelAsArrows: () => true,
    wheelRows: () => 2,
  })
  scroll.settle(5)
  assert.equal(scroll.wheel(wheel("scroll-down"), 3), true)
  assert.equal(scroll.offset(), 1)
  const stepped = held()
  const rows = createScroll({
    total: () => 30,
    offset: stepped.offset,
    wheelRows: () => 2,
  })
  rows.settle(5)
  assert.equal(rows.wheel(wheel("scroll-down"), 3), true)
  assert.equal(rows.offset(), 2)
})

test("the thumb is the share of the content in view", () => {
  const state = held()
  const scroll = createScroll({ total: () => 20, offset: state.offset })
  const thumb = scroll.thumb(5)
  assert.deepEqual(thumb, { top: 0, height: 1 })
  assert.equal(scroll.thumb(5), thumb, "the thumb object is reused")
  scroll.scrollTo(15)
  assert.deepEqual(scroll.thumb(5), { top: 4, height: 1 })
  const fits = createScroll({ total: () => 5, offset: held().offset })
  assert.equal(fits.thumb(5), null)
})

test("a controlled offset follows its owner and waits for it", () => {
  let owner = 0
  const writes: number[] = []
  const scroll = createScroll({
    total: () => 20,
    offset: {
      get: () => owner,
      set: (next: number) => {
        writes.push(next)
        return true
      },
    },
  })
  assert.equal(scroll.settle(4), 0)
  assert.equal(scroll.scrollTo(10), false, "the owner has not passed the row back yet")
  assert.deepEqual(writes, [10])
  owner = 10
  assert.equal(scroll.settle(4), 10)
  owner = 99
  assert.equal(scroll.settle(4), 16, "the view clamps what its owner passes")
  assert.deepEqual(writes, [10, 16])
})

test("an end anchor keeps the distance to the end as rows arrive", () => {
  let total = 20
  const state = held()
  const scroll = createScroll({
    total: () => total,
    offset: state.offset,
    anchor: () => "end",
  })
  assert.equal(scroll.settle(4), 0)
  assert.equal(scroll.scrollTo(13), true)
  total = 25
  assert.equal(scroll.settle(4), 18)
})

test("a scroll attempt is ignored, vetoed, requested or moved", () => {
  const loose = held()
  const view = tracked({ total: () => 20, offset: loose.offset })
  assert.equal(view.settle(5), 0)
  assert.equal(view.scrollTo(0), false)
  assert.equal(view.lastOutcome(), SCROLL_IGNORED, "already at the row")
  assert.equal(view.keys(key("char", { text: "x" })), false)
  assert.equal(view.lastOutcome(), SCROLL_IGNORED, "a key that doesn't scroll")
  assert.equal(view.wheel(wheel("scroll-left"), 3), false)
  assert.equal(view.lastOutcome(), SCROLL_IGNORED, "a sideways wheel")
  assert.equal(view.scrollToEnd(), true)
  assert.equal(view.lastOutcome(), SCROLL_MOVED)
  assert.equal(view.scrollToEnd(), false)
  assert.equal(view.lastOutcome(), SCROLL_IGNORED, "the end again")

  const vetoing = controlled(10)
  const stopped = tracked({ total: () => 20, offset: vetoing.offset })
  assert.equal(stopped.settle(5), 10)
  vetoing.answer("veto")
  assert.equal(stopped.scrollTo(15), false)
  assert.equal(stopped.lastOutcome(), SCROLL_VETOED)
  assert.equal(stopped.offset(), 10, "a veto leaves the row in view")

  const holding = controlled(10)
  const waiting = tracked({ total: () => 20, offset: holding.offset })
  assert.equal(waiting.settle(5), 10)
  holding.answer("hold")
  assert.equal(waiting.scrollTo(15), false, "the owner hasn't passed the row back")
  assert.equal(waiting.lastOutcome(), SCROLL_REQUESTED)
  assert.equal(waiting.offset(), 10, "so the row in view stays")
  holding.pass()
  assert.equal(waiting.settle(5), 15, "the request lands when the owner passes it")

  const echoing = controlled(10)
  const moving = tracked({ total: () => 20, offset: echoing.offset })
  assert.equal(moving.settle(5), 10)
  assert.equal(moving.scrollTo(15), true)
  assert.equal(moving.lastOutcome(), SCROLL_MOVED)
})

test("a request for the row already drawn takes nothing, even with a stale offset", () => {
  const sticky = controlled(8)
  const view = tracked({ total: () => 20, offset: sticky.offset, stickToEnd: () => true })
  assert.equal(view.settle(5), 15, "the end is drawn from a stale offset")
  assert.equal(sticky.offset.get(), 8, "and the offset is still the caller's")
  sticky.answer("hold")
  assert.equal(view.keys(key("down")), false)
  assert.equal(view.lastOutcome(), SCROLL_IGNORED, "no row is below the one drawn")
  assert.equal(view.wheel(wheel("scroll-down"), 3), false)
  assert.equal(view.lastOutcome(), SCROLL_IGNORED, "so the wheel goes on")
  assert.equal(view.scrollToEnd(), false)
  assert.equal(view.lastOutcome(), SCROLL_IGNORED, "and End goes on")
  assert.equal(view.offset(), 15, "the view stays at its end")
  assert.equal(sticky.asked(), 15, "the stale offset is written to the row drawn")

  sticky.answer("hold")
  assert.equal(view.keys(key("home")), false, "Home asks for another row")
  assert.equal(view.lastOutcome(), SCROLL_REQUESTED, "the owner took it")
  assert.equal(scrollConsumed(view.lastOutcome()), true, "so the key is this view's")
  assert.equal(view.offset(), 15, "the drawn row waits for its owner")
  sticky.pass()
  assert.equal(view.settle(5), 0, "and follows it once it lands")
})

test("a thumb takes the viewport's height even when the content fits", () => {
  const state = held()
  const scroll = createScroll({ total: () => 3, offset: state.offset })
  assert.equal(scroll.thumb(5), null)
  assert.equal(scroll.keys(key("down")), false, "the whole content is in view")
  assert.equal(scroll.scrollTo(1), false)
  assert.equal(state.value(), 0)
  assert.deepEqual(scroll.thumb(2), { top: 0, height: 1 }, "the height it now knows")
  assert.equal(scroll.keys(key("down")), true, "a row is below the view now")
  assert.deepEqual(scroll.thumb(2), { top: 1, height: 1 })
})

test("a taken event is a moved row or a request its owner accepted", () => {
  assert.equal(scrollConsumed(SCROLL_IGNORED), false)
  assert.equal(scrollConsumed(SCROLL_VETOED), false)
  assert.equal(scrollConsumed(SCROLL_REQUESTED), true)
  assert.equal(scrollConsumed(SCROLL_MOVED), true)
})

test("a view keeps its first row in view through random steps", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const next = random(seed)
    let total = below(next, 40)
    let rows = 1 + below(next, 10)
    let anchor: ScrollAnchor = below(next, 2) === 0 ? "top" : "end"
    let stick = below(next, 2) === 0
    const state = held()
    const scroll = createScroll({
      total: () => total,
      offset: state.offset,
      anchor: () => anchor,
      stickToEnd: () => stick,
    })
    for (let step = 0; step < 40; step++) {
      const op = below(next, 12)
      if (op === 0) {
        total = below(next, 40)
      } else if (op === 1) {
        rows = 1 + below(next, 10)
      } else if (op === 2) {
        stick = !stick
      } else if (op === 3) {
        anchor = anchor === "top" ? "end" : "top"
      } else if (op === 4) {
        scroll.scrollTo(below(next, 50) - 5)
      } else if (op === 5) {
        scroll.scrollToEnd()
      } else if (op === 6) {
        scroll.scrollToStart()
      } else if (op === 7) {
        scroll.keys(key("down"))
      } else if (op === 8) {
        scroll.keys(key("pagedown"))
      } else if (op === 9) {
        scroll.wheel(wheel("scroll-down"), 1 + below(next, 5))
      } else if (op === 10) {
        scroll.reveal(below(next, 50) - 5)
      } else {
        scroll.scrollToIndex(below(next, 50) - 5)
      }
      const where = `seed ${seed}, step ${step}`
      const offset = scroll.settle(rows)
      const most = Math.max(0, total - rows)
      assert.ok(offset >= 0 && offset <= most, `${where}: row ${offset} of ${most}`)
      assert.equal(scroll.isAtStart(), offset === 0, `${where}: the start`)
      assert.equal(scroll.isAtEnd(), offset >= most, `${where}: the end`)
      assert.equal(scroll.settle(rows), offset, `${where}: settling again`)
      const thumb = scroll.thumb(rows)
      if (total <= rows) {
        assert.equal(thumb, null, `${where}: the content fits`)
        continue
      }
      assert.ok(thumb !== null, `${where}: a thumb`)
      assert.ok(thumb.height >= 1 && thumb.height <= rows, `${where}: the thumb's height`)
      assert.ok(thumb.top >= 0 && thumb.top + thumb.height <= rows, `${where}: the thumb's top`)
      const top = thumb.top
      const height = thumb.height
      const again = scroll.thumb(rows)
      assert.ok(again !== null, `${where}: a thumb again`)
      assert.equal(again.top, top, `${where}: the thumb stays`)
      assert.equal(again.height, height, `${where}: the thumb's height stays`)
    }
  }
})

test("an end anchor keeps the distance to the end through random content changes", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const next = random(seed)
    let total = 1 + below(next, 50)
    const rows = 1 + below(next, 10)
    const state = held()
    const scroll = createScroll({ total: () => total, offset: state.offset, anchor: () => "end" })
    let offset = scroll.settle(rows)
    for (let step = 0; step < 60; step++) {
      const before = total
      total =
        below(next, 2) === 0 ? total + 1 + below(next, 6) : Math.max(0, total - 1 - below(next, 6))
      const most = Math.max(0, total - rows)
      const wanted = offset + (total - before)
      offset = scroll.settle(rows)
      assert.equal(
        offset,
        Math.max(0, Math.min(most, wanted)),
        `seed ${seed}, step ${step}: the anchored row`,
      )
    }
  }
})

test("stickToEnd follows new rows at the end and lets go away from it", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const next = random(seed)
    const rows = 1 + below(next, 8)
    let total = rows + below(next, 25)
    const state = held()
    const scroll = createScroll({
      total: () => total,
      offset: state.offset,
      stickToEnd: () => true,
    })
    let offset = scroll.settle(rows)
    for (let step = 0; step < 60; step++) {
      const where = `seed ${seed}, step ${step}`
      const atEnd = offset >= Math.max(0, total - rows)
      if (below(next, 4) === 0) {
        scroll.keys(below(next, 2) === 0 ? key("up") : key("home"))
        offset = scroll.settle(rows)
        assert.ok(offset >= 0 && offset <= Math.max(0, total - rows), where)
        continue
      }
      total += 1 + below(next, 6)
      const most = Math.max(0, total - rows)
      const expected = atEnd ? most : Math.max(0, Math.min(most, offset))
      offset = scroll.settle(rows)
      assert.equal(offset, expected, `${where}: ${atEnd ? "the end follows" : "the view stays"}`)
    }
  }
})

test("a view reports the row in view move and takes a request its owner holds", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const next = random(seed)
    const total = 1 + below(next, 30)
    const rows = 1 + below(next, 8)
    const owner = controlled(below(next, 10))
    const scroll = tracked({ total: () => total, offset: owner.offset })
    const most = Math.max(0, total - rows)
    for (let step = 0; step < 40; step++) {
      const where = `seed ${seed}, step ${step}`
      const mode = below(next, 4)
      owner.answer(mode === 0 ? "veto" : mode === 1 ? "hold" : "echo")
      const before = scroll.settle(rows)
      const pick = below(next, 3)
      const moved =
        pick === 0
          ? scroll.keys(below(next, 2) === 0 ? key("down") : key("up"))
          : pick === 1
            ? scroll.wheel(wheel("scroll-down"), 1 + below(next, 3))
            : scroll.scrollTo(below(next, 40) - 5)
      const outcome = scroll.lastOutcome()
      const after = scroll.settle(rows)
      assert.equal(moved, after !== before, `${where}: the boolean is the row moving`)
      assert.ok(after >= 0 && after <= most, `${where}: row ${after} of ${most}`)
      if (mode === 0) {
        assert.ok(outcome === SCROLL_VETOED || outcome === SCROLL_IGNORED, `${where}: vetoed`)
        assert.equal(scrollConsumed(outcome), false, `${where}: the event goes on`)
        assert.equal(after, before, `${where}: a veto leaves the row`)
      } else if (mode === 1) {
        assert.ok(outcome === SCROLL_REQUESTED || outcome === SCROLL_IGNORED, `${where}: held`)
        if (outcome === SCROLL_REQUESTED) {
          assert.equal(scrollConsumed(outcome), true, `${where}: the event stays here`)
          assert.equal(after, before, `${where}: a held request leaves the row`)
          assert.ok(owner.asked() >= 0 && owner.asked() <= most, `${where}: the row it asks for`)
          owner.pass()
          assert.equal(scroll.settle(rows), owner.asked(), `${where}: the owner's row lands`)
        }
      } else {
        assert.ok(outcome === SCROLL_MOVED || outcome === SCROLL_IGNORED, `${where}: echoed`)
        if (outcome === SCROLL_MOVED) {
          assert.equal(scrollConsumed(outcome), true, `${where}: the event stays here`)
          assert.ok(owner.asked() >= 0 && owner.asked() <= most, `${where}: the row it asks for`)
        }
      }
      const settled = scroll.settle(rows)
      assert.equal(scroll.settle(rows), settled, `${where}: settling again`)
      assert.ok(settled >= 0 && settled <= most, `${where}: row ${settled} of ${most}`)
    }
  }
})

test("a scroll area draws the row it reports through random steps", () => {
  for (let seed = 1; seed <= 25; seed++) {
    const next = random(seed)
    let count = 4 + below(next, 25)
    let lines = Array.from({ length: count }, (_, index) => `row ${index}`)
    const anchor: ScrollAnchor = below(next, 2) === 0 ? "top" : "end"
    let offset = below(next, 8)
    let drawn = offset
    const requested: { value: number; most: number }[] = []
    const app = createTestApp({
      mouse: true,
      columns: 10,
      rows: 4,
      view: (frame) => {
        drawn = offset
        ScrollArea.Root(
          frame,
          {
            lines,
            offset,
            anchor,
            onOffsetChange: (value) => {
              requested.push({ value, most: Math.max(0, count - 4) })
              offset = value
            },
          },
          (root) => ScrollArea.Viewport(root, frame.rect),
        )
      },
    })
    for (let step = 0; step < 30; step++) {
      const where = `seed ${seed}, step ${step}`
      const op = below(next, 6)
      if (op === 0) {
        app.press("down")
      } else if (op === 1) {
        app.press("up")
      } else if (op === 2) {
        app.press("end")
      } else if (op === 3) {
        app.press("home")
      } else if (op === 4) {
        app.wheel(1, 1, below(next, 2) === 0 ? "down" : "up")
      } else {
        count = 4 + below(next, 25)
        lines = Array.from({ length: count }, (_, index) => `row ${index}`)
        app.frame.redraw()
      }
      const shown = plain(app.screen())
      const most = Math.max(0, count - 4)
      assert.ok(offset >= 0 && offset <= most, `${where}: the owner's row ${offset} of ${most}`)
      assert.equal(firstRow(shown), Math.min(most, drawn), `${where}: the row it drew`)
      const flushed = plain(app.screen())
      assert.deepEqual(plain(app.screen()), flushed, `${where}: a settled view stays`)
      for (const request of requested) {
        assert.ok(request.value >= 0 && request.value <= request.most, `${where}: ${request.value}`)
      }
    }
  }
})

test("a controlled scroll area takes the requests it accepts and lets a veto through", () => {
  for (let seed = 1; seed <= 25; seed++) {
    const next = random(seed)
    const lines = Array.from({ length: 4 + below(next, 20) }, (_, index) => `row ${index}`)
    const most = lines.length - 4
    let offset = 0
    let veto = false
    let vetoed = false
    const heard: string[] = []
    const requests: number[] = []
    const app = createTestApp({
      mouse: true,
      columns: 10,
      rows: 4,
      keys: (pressed) => {
        heard.push(pressed.name)
        return false
      },
      view: (frame) =>
        ScrollArea.Root(
          frame,
          {
            lines,
            offset,
            onOffsetChange: (value, details) => {
              if (veto) {
                vetoed = true
                details.cancel()
                return
              }
              offset = value
              requests.push(value)
            },
          },
          (root) => ScrollArea.Viewport(root, frame.rect),
        ),
    })
    for (let step = 0; step < 30; step++) {
      const where = `seed ${seed}, step ${step}`
      veto = below(next, 4) === 0
      vetoed = false
      const heardAt = heard.length
      const askedAt = requests.length
      const before = offset
      const op = below(next, 5)
      if (op === 0) {
        app.press("down")
      } else if (op === 1) {
        app.press("up")
      } else if (op === 2) {
        app.press("home")
      } else if (op === 3) {
        app.press("end")
      } else {
        app.wheel(1, 1, below(next, 2) === 0 ? "down" : "up")
      }
      const accepted = requests.length > askedAt
      assert.equal(heard.length - heardAt, accepted ? 0 : 1, `${where}: the event`)
      if (vetoed) {
        assert.equal(accepted, false, `${where}: a veto took nothing`)
        assert.equal(offset, before, `${where}: a veto leaves the owner's row`)
      }
      if (accepted) {
        assert.equal(offset, requests[requests.length - 1], `${where}: the owner's row`)
        assert.ok(offset >= 0 && offset <= most, `${where}: row ${offset} of ${most}`)
      }
      assert.equal(firstRow(plain(app.screen())), Math.min(most, offset), `${where}: the row`)
    }
  }
})

test("a scroll area whose body draws itself still knows how tall it is", () => {
  const heard: string[] = []
  const changes: number[] = []
  const app = createTestApp({
    columns: 10,
    rows: 5,
    keys: (pressed) => {
      heard.push(pressed.name)
      return false
    },
    view: (frame) =>
      ScrollArea.Root(frame, { total: 3, onOffsetChange: (value) => changes.push(value) }, (root) =>
        ScrollArea.Viewport(root, frame.rect, () => {}),
      ),
  })
  app.press("down")
  assert.deepEqual(heard, ["down"], "the key went on: all of the content is in view")
  assert.deepEqual(changes, [], "the view asked for no row")
  app.press("end")
  assert.deepEqual(heard, ["down", "end"])
})

test("a sticky controlled view lets the wheel, Down and End go on at its drawn end", () => {
  let inner = 0
  let outer = 0
  const heard: string[] = []
  const app = createTestApp({
    mouse: true,
    columns: 10,
    rows: 4,
    keys: (pressed) => {
      heard.push(pressed.name)
      return false
    },
    view: (frame) =>
      ScrollArea.Root(
        frame,
        { id: "outer", total: 30, focusable: false, onOffsetChange: (value) => (outer = value) },
        (outerRoot) =>
          ScrollArea.Viewport(outerRoot, frame.rect, () => {
            ScrollArea.Root(
              frame,
              {
                id: "inner",
                lines: ["a", "b", "c"],
                offset: inner,
                stickToEnd: true,
                onOffsetChange: (value) => (inner = value),
              },
              (innerRoot) => ScrollArea.Viewport(innerRoot, { x: 0, y: 0, columns: 10, rows: 2 }),
            )
          }),
      ),
  })
  assert.equal(app.focused(), "inner/viewport")
  assert.deepEqual(plain(app.screen()).slice(0, 2), ["b", "c"], "the end of a stale offset")
  app.wheel(1, 1, "down")
  assert.equal(outer, 3, "the wheel went on to the view around it")
  assert.deepEqual(plain(app.screen()).slice(0, 2), ["b", "c"], "the inner view stayed at its end")
  app.press("down")
  assert.deepEqual(heard, ["down"], "Down went on too")
  app.press("end")
  assert.deepEqual(heard, ["down", "end"], "and so did End")
  app.press("home")
  assert.deepEqual(heard, ["down", "end"], "Home asked for a row above, so the view took it")
  assert.equal(inner, 0)
  assert.deepEqual(plain(app.screen()).slice(0, 2), ["a", "b"])
  app.press("down")
  assert.deepEqual(heard, ["down", "end"], "a row is below the view now, so it takes the key")
  assert.equal(inner, 1)
  assert.deepEqual(plain(app.screen()).slice(0, 2), ["b", "c"])
})
