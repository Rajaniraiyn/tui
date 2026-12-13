import assert from "node:assert/strict"
import { test } from "node:test"
import {
  createCamera,
  createFixedStep,
  createSprite,
  createTestApp,
  createTilemap,
  drawSprite,
  drawTilemap,
  Hit,
  lerp,
  moveBody,
  overlaps,
  type Rect,
  type Tile,
  touches,
} from "../src/index.ts"

const ROOM = ["#######", "#.....#", "#..*..#", "#.....#", "#######"]
const tiles: Record<string, Tile> = { "#": { solid: true, fg: "#888888" }, ".": { char: " " } }

const tilemapScreen = (
  art: string[],
  rect: Rect,
  cameraX: number,
  cameraY: number,
  columns: number,
  rows: number,
) => {
  const map = createTilemap(art, tiles)
  const camera = createCamera()
  camera.x = cameraX
  camera.y = cameraY
  const app = createTestApp({
    columns,
    rows,
    view: (frame) => {
      drawTilemap(frame, map, rect, camera)
    },
  })
  return app.screen()
}

test("a sprite draws its art at a rounded cell, and a space shows what's under it", () => {
  const ship = createSprite([" ^ ", "<r>"], { r: { char: "█", fg: "#ff0000" } })
  assert.equal(ship.columns, 3)
  assert.equal(ship.rows, 2)
  const app = createTestApp({
    columns: 6,
    rows: 3,
    view: (frame) => {
      frame.cells.chars.fill(".".codePointAt(0) ?? 0)
      drawSprite(frame, ship, 1.4, 0.6)
    },
  })
  assert.equal(app.screen()[0], "......")
  assert.equal(app.screen()[1], "..^...")
  assert.equal(app.screen()[2], ".<█>..")
  assert.equal(app.cell(2, 2).fg, "#ff0000")
})

test("a sprite is clipped to its rect, and leaves out characters that aren't one cell wide", () => {
  const art = createSprite(["a😀b"])
  const app = createTestApp({
    columns: 6,
    rows: 1,
    view: (frame) => {
      drawSprite(frame, art, -1, 0)
      drawSprite(frame, art, 3, 0, { x: 0, y: 0, columns: 5, rows: 1 })
    },
  })
  assert.equal(app.screen()[0], " b a")
})

test("a tilemap draws what the camera sees, and the camera stays inside the map", () => {
  const map = createTilemap(ROOM, tiles)
  const camera = createCamera()
  camera.follow(5, 3, 4, 3, map)
  assert.deepEqual([camera.x, camera.y], [3, 2])
  camera.follow(0, 0, 4, 3, map)
  assert.deepEqual([camera.x, camera.y], [0, 0])
  camera.follow(3, 2, 20, 20, map)
  assert.deepEqual([camera.x, camera.y], [0, 0])
  camera.follow(NaN, 2, 4, 3, map)
  camera.follow(3, Infinity, 4, 3, map)
  assert.deepEqual([camera.x, camera.y], [0, 0])
  const app = createTestApp({
    columns: 4,
    rows: 3,
    view: (frame) => {
      camera.follow(3, 3, 4, 3, map)
      drawTilemap(frame, map, frame.rect, camera)
    },
  })
  assert.deepEqual(app.screen(), ["  *", "", "####"])
  assert.equal(app.cell(0, 2).fg, "#888888")
})

test("a tilemap finds, reads and changes its tiles, and is solid outside", () => {
  const map = createTilemap(ROOM, tiles)
  assert.deepEqual(map.find("*"), [{ x: 3, y: 2 }])
  assert.deepEqual(map.find("?"), [])
  assert.equal(map.get(3.7, 2.2), "*")
  assert.equal(map.get(-1, 0), "")
  map.set(3, 2, ".")
  map.set(99, 99, "*")
  assert.equal(map.get(3, 2), ".")
  assert.equal(map.solid(0, 0), true)
  assert.equal(map.solid(1, 1), false)
  assert.equal(map.solid(-1, 2), true)
  assert.equal(map.solid(7, 2), true)
  assert.equal(map.get(NaN, 2), "")
  assert.equal(map.get(2, NaN), "")
  assert.equal(map.solid(NaN, 2), true)
  assert.equal(map.solid(2, NaN), true)
})

test("boxes overlap only when they share some area", () => {
  const a = { x: 0, y: 0, columns: 2, rows: 2 }
  assert.equal(overlaps(a, { x: 1.5, y: 1.5, columns: 1, rows: 1 }), true)
  assert.equal(overlaps(a, { x: 2, y: 0, columns: 1, rows: 1 }), false)
  assert.equal(overlaps(a, { x: 0, y: -1, columns: 1, rows: 1 }), false)
})

test("a body stops flush against walls, and says which side it hit", () => {
  const map = createTilemap(ROOM, tiles)
  const body = { x: 2, y: 2, columns: 1, rows: 1 }
  assert.equal(moveBody(map, body, 1.25, 0), 0)
  assert.equal(body.x, 3.25)
  assert.equal(moveBody(map, body, 10, 0), Hit.right)
  assert.equal(body.x, 5)
  assert.equal(moveBody(map, body, -10, 0), Hit.left)
  assert.equal(body.x, 1)
  assert.equal(moveBody(map, body, 0, 5), Hit.bottom)
  assert.equal(body.y, 3)
  assert.equal(moveBody(map, body, 3, -0.4), 0)
  assert.equal(moveBody(map, body, 0, -9), Hit.top)
  assert.equal(body.y, 1)
  // Both at once, into the corner.
  assert.equal(moveBody(map, body, 9, 9), Hit.right | Hit.bottom)
  assert.deepEqual([body.x, body.y], [5, 3])
  assert.equal(touches(map, { x: 2.5, y: 2, columns: 1, rows: 1 }, "*"), true)
  assert.equal(touches(map, { x: 1, y: 1, columns: 1, rows: 1 }, "*"), false)
})

test("a fast body doesn't pass through a thin wall", () => {
  const map = createTilemap(["#...#...#"], tiles)
  const body = { x: 1, y: 0, columns: 1, rows: 1 }
  assert.equal(moveBody(map, body, 40, 0), Hit.right)
  assert.equal(body.x, 3)
})

test("a body that isn't a box of numbers stays where it is", () => {
  const map = createTilemap(ROOM, tiles)
  const body = { x: 2, y: 2, columns: 1, rows: 1 }
  assert.equal(moveBody(map, body, NaN, 0), 0)
  assert.equal(moveBody(map, body, 0, Infinity), 0)
  assert.equal(moveBody(map, body, -Infinity, NaN), 0)
  assert.deepEqual([body.x, body.y], [2, 2])
  assert.equal(moveBody(map, { x: NaN, y: 2, columns: 1, rows: 1 }, 1e16, 0), 0)
  assert.equal(moveBody(map, { x: 2, y: NaN, columns: 1, rows: 1 }, 0, 1e16), 0)
  assert.equal(moveBody(map, { x: 2, y: 2, columns: Infinity, rows: 1 }, 1, 0), 0)
  assert.equal(moveBody(map, { x: 2, y: 2, columns: 1, rows: NaN }, 0, 1), 0)
})

test("a body stops at the map's edge however far it asks to move", () => {
  const map = createTilemap(ROOM, tiles)
  const body = { x: 2, y: 2, columns: 1, rows: 1 }
  assert.equal(moveBody(map, body, 1e16, 0), Hit.right)
  assert.equal(body.x, 5)
  assert.equal(moveBody(map, body, -1e16, -1e16), Hit.left | Hit.top)
  assert.deepEqual([body.x, body.y], [1, 1])
})

test("a box with no cell under it passes through the map", () => {
  const map = createTilemap(ROOM, tiles)
  const flat = { x: 0, y: 0, columns: 1, rows: 0 }
  assert.equal(moveBody(map, flat, 0.5, 0), 0)
  assert.deepEqual([flat.x, flat.y], [0.5, 0])
  const outside = { x: -5, y: 0, columns: 1, rows: 0 }
  assert.equal(moveBody(map, outside, 0.5, 0), 0)
  assert.equal(outside.x, -4.5)
})

test("a box the map can't see moves as far as it likes", () => {
  const map = createTilemap(["."], { ".": {} })
  const reversed = { x: 1e16, y: 0, columns: -1e16, rows: 1 }
  assert.equal(moveBody(map, reversed, 1e16, 0), 0)
  assert.equal(reversed.x, 2e16)
  const tiny = { x: 0, y: 0, columns: 1e-7, rows: 1 }
  assert.equal(moveBody(map, tiny, 1e16, 0), Hit.right)
  assert.ok(Math.abs(tiny.x - (1 - 1e-7)) < 1e-12)
})

test("a box the map can't hold is read only where the map is", () => {
  const map = createTilemap(ROOM, tiles)
  assert.equal(touches(map, { x: -100, y: 2, columns: 200, rows: 1 }, "*"), true)
  assert.equal(touches(map, { x: 0, y: 0, columns: 1e9, rows: 1 }, "*"), false)
  assert.equal(touches(map, { x: 0, y: 0, columns: Infinity, rows: 1 }, "*"), false)
  assert.equal(touches(map, { x: 0, y: 0, columns: NaN, rows: 1 }, "*"), false)
  assert.equal(touches(map, { x: 0, y: 0, columns: 0, rows: 0 }, ""), false)
})

test("a fixed step ticks at its rate whatever the frames, and keeps an app without fps drawing", () => {
  let ticks = 0
  let seconds = 0
  const fixed = createFixedStep(
    (step) => {
      ticks++
      seconds = step
    },
    { rate: 50 },
  )
  let alpha = -1
  const app = createTestApp({
    columns: 4,
    rows: 1,
    view: (frame) => {
      alpha = fixed.update(frame)
    },
  })
  assert.equal(ticks, 0)
  app.advance(10)
  assert.equal(ticks, 0)
  assert.ok(Math.abs(alpha - 0.5) < 1e-9)
  app.advance(35)
  assert.equal(ticks, 2)
  assert.equal(seconds, 0.02)
  assert.ok(Math.abs(alpha - 0.25) < 1e-9)
  assert.equal(fixed.ticks, 2)
  // A stall catches up at most 250 ms.
  app.advance(5000)
  assert.equal(ticks, 2 + 12)
  fixed.reset()
  assert.equal(fixed.alpha, 0)
  app.advance(1000)
  assert.equal(ticks, 14)
  app.advance(20)
  assert.equal(ticks, 15)
})

test("lerp is between its ends", () => {
  assert.equal(lerp(2, 4, 0), 2)
  assert.equal(lerp(2, 4, 0.5), 3)
  assert.equal(lerp(2, 4, 1), 4)
})

test("a fixed step ticks like one at 60 when its rate can't be used", () => {
  for (const rate of [Infinity, -Infinity, NaN, 0, -60]) {
    const fixed = createFixedStep(() => {}, { rate })
    let alpha = -1
    const app = createTestApp({
      columns: 2,
      rows: 1,
      view: (frame) => {
        alpha = fixed.update(frame)
      },
    })
    app.advance(20)
    assert.equal(fixed.ticks, 1, `rate ${rate}`)
    assert.ok(Math.abs(alpha - 0.2) < 1e-9, `rate ${rate}`)
  }
  const fast = createFixedStep(() => {}, { rate: 2000 })
  const app = createTestApp({
    columns: 2,
    rows: 1,
    view: (frame) => {
      fast.update(frame)
    },
  })
  app.advance(100)
  assert.equal(fast.ticks, 100)
})

test("a fixed step catches up 250 ms when its most can't be used", () => {
  for (const most of [Infinity, -Infinity, NaN, -5]) {
    let ticks = 0
    const fixed = createFixedStep(() => ticks++, { rate: 50, most })
    let alpha = -1
    const app = createTestApp({
      columns: 2,
      rows: 1,
      view: (frame) => {
        alpha = fixed.update(frame)
      },
    })
    app.advance(5000)
    assert.equal(ticks, 12, `most ${most}`)
    assert.ok(Math.abs(alpha - 0.5) < 1e-9, `most ${most}`)
  }
})

test("a fixed step runs at most 1000 ticks however long a pause it catches up", () => {
  for (const [rate, most] of [
    [1000, 1e16],
    [60, 1e6],
  ]) {
    const fixed = createFixedStep(() => {}, { rate, most })
    const app = createTestApp({
      columns: 2,
      rows: 1,
      view: (frame) => {
        fixed.update(frame)
      },
    })
    app.advance(1e16)
    assert.equal(fixed.ticks, 1000, `rate ${rate} most ${most}`)
    assert.ok(fixed.alpha >= 0 && fixed.alpha < 1e-9, `rate ${rate} most ${most}`)
  }
})

test("a fixed step runs 1000 ticks at most after a frame just short of a step", () => {
  let time = 0
  const fixed = createFixedStep(() => {}, { rate: 60, most: 1e6 })
  const app = createTestApp({
    columns: 2,
    rows: 1,
    view: (frame) => {
      frame.time = time
      fixed.update(frame)
    },
  })
  app.advance(15)
  time = 16.66666666666
  app.advance(15)
  assert.equal(fixed.ticks, 0)
  assert.ok(fixed.alpha > 0.99 && fixed.alpha < 1, `alpha ${fixed.alpha}`)
  time = 1e6
  app.advance(15)
  assert.ok(fixed.ticks <= 1000, `ran ${fixed.ticks} ticks`)
  assert.ok(fixed.alpha >= 0 && fixed.alpha < 1, `alpha ${fixed.alpha}`)
})

test("a fixed step ignores a frame whose time isn't a number", () => {
  let ticks = 0
  const fixed = createFixedStep(() => ticks++, { rate: 50 })
  let broken = true
  const app = createTestApp({
    columns: 2,
    rows: 1,
    view: (frame) => {
      if (broken) {
        frame.time = NaN
      }
      fixed.update(frame)
    },
  })
  app.advance(40)
  assert.equal(ticks, 0)
  assert.equal(fixed.alpha, 0)
  broken = false
  app.advance(40)
  assert.equal(ticks, 0)
  app.advance(60)
  assert.equal(ticks, 3)
  assert.equal(fixed.alpha, 0)
})

test("a tilemap draws only the part of a view its screen and map hold", () => {
  const map = createTilemap(ROOM, tiles)
  const camera = createCamera()
  const app = createTestApp({
    columns: 4,
    rows: 2,
    view: (frame) => {
      drawTilemap(frame, map, { x: 0, y: 0, columns: 1e16, rows: 1e16 }, camera)
    },
  })
  assert.deepEqual(app.screen(), ["####", "#"])
})

test("a tilemap draws a view whose numbers are too big to count up", () => {
  const map = createTilemap(ROOM, tiles)
  const corner = ["####", "#", "#  *", "#"]
  const across = createCamera()
  across.x = -1e16
  const acrossApp = createTestApp({
    columns: 4,
    rows: 4,
    view: (frame) => {
      drawTilemap(frame, map, { x: -1e16, y: 0, columns: 2e16, rows: 4 }, across)
    },
  })
  assert.deepEqual(acrossApp.screen(), corner)
  const down = createCamera()
  down.y = -1e16
  const downApp = createTestApp({
    columns: 4,
    rows: 4,
    view: (frame) => {
      drawTilemap(frame, map, { x: 0, y: -1e16, columns: 4, rows: 2e16 }, down)
    },
  })
  assert.deepEqual(downApp.screen(), corner)
  const away = createCamera()
  const awayApp = createTestApp({
    columns: 4,
    rows: 4,
    view: (frame) => {
      drawTilemap(frame, map, { x: 1e16, y: 0, columns: 4, rows: 4 }, away)
    },
  })
  assert.deepEqual(awayApp.screen(), ["", "", "", ""])
})

test("a tilemap stops a far-off view at the map's last column and row", () => {
  const across = { x: -1e16, y: 0, columns: 2e16, rows: 2 }
  assert.deepEqual(tilemapScreen(["abc", "def"], across, -1e16, 0, 4, 2), ["abc", "def"])
  assert.deepEqual(tilemapScreen(["a", "b"], across, -1e16, 0, 4, 2), ["a", "b"])
  const down = { x: 0, y: -1e16, columns: 3, rows: 2e16 }
  assert.deepEqual(tilemapScreen(["abc", "def", "ghi"], down, 0, -1e16, 3, 4), [
    "abc",
    "def",
    "ghi",
    "",
  ])
  assert.deepEqual(tilemapScreen(["abc"], down, 0, -1e16, 3, 4), ["abc", "", "", ""])
})

test("a tilemap draws nothing through a view that isn't a size", () => {
  const map = createTilemap(ROOM, tiles)
  const camera = createCamera()
  const app = createTestApp({
    columns: 4,
    rows: 2,
    view: (frame) => {
      drawTilemap(frame, map, frame.rect, camera)
      drawTilemap(frame, map, { x: 0, y: 0, columns: Infinity, rows: 2 }, camera)
      drawTilemap(frame, map, { x: NaN, y: 0, columns: 4, rows: 2 }, camera)
    },
  })
  assert.deepEqual(app.screen(), ["####", "#"])
})
