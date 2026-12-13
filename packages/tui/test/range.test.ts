import assert from "node:assert/strict"
import { test } from "node:test"
import {
  cellOfValue,
  createRange,
  fractionOfValue,
  type Key,
  type KeyName,
  snapToStep,
  stepValue,
  valueAtCellValue,
} from "../src/index.ts"

function key(name: KeyName, extra: { shift?: boolean; alt?: boolean; ctrl?: boolean } = {}): Key {
  return {
    name,
    text: "",
    base: name,
    event: "press",
    ctrl: extra.ctrl === true,
    alt: extra.alt === true,
    shift: extra.shift === true,
    alone: true,
  }
}

test("snapping keeps the step's decimals and reaches both ends", () => {
  assert.equal(snapToStep(0.3, 0, 1, 0.1), 0.3)
  assert.equal(snapToStep(0.31, 0, 1, 0.1), 0.3)
  assert.equal(snapToStep(0.36, 0, 1, 0.1), 0.4)
  assert.equal(snapToStep(-5, 0, 10, 3), 0)
  assert.equal(snapToStep(99, 0, 10, 3), 10)
  assert.equal(snapToStep(4, 0, 10, 3), 3)
  assert.equal(stepValue(0.2, 0.1, 0, 1, 0.1), 0.3)
  assert.equal(snapToStep(0.30000000000000004, 0, 1, 0.1), 0.3)
})

type CommitRecord = { values: readonly number[]; reason: string; thumb: number }
function harness(
  values: number[] = [50],
  extra: { gap?: number; disabled?: boolean; step?: number; min?: number; max?: number } = {},
): {
  range: ReturnType<typeof createRange>
  commits: CommitRecord[]
  readonly values: readonly number[]
} {
  let current: readonly number[] = values
  const commits: CommitRecord[] = []
  const range = createRange({
    min: () => extra.min ?? 0,
    max: () => extra.max ?? 100,
    step: () => extra.step ?? 1,
    minStepsBetween: () => extra.gap ?? 0,
    disabled: () => extra.disabled === true,
    values: () => current,
    set: (next) => {
      current = next
      return true
    },
    onCommit: (next, details, thumb) =>
      commits.push({ values: next, reason: details.reason, thumb }),
  })
  return {
    range,
    commits,
    get values() {
      return current
    },
  }
}

test("the arrows step, Shift steps large, Alt small, and the page keys use the large step", () => {
  const run = harness()
  run.range.keys(key("right"))
  assert.deepEqual(run.values, [51])
  run.range.keys(key("up", { shift: true }))
  assert.deepEqual(run.values, [61])
  run.range.keys(key("down", { alt: true }))
  assert.deepEqual(run.values, [60])
  run.range.keys(key("pageup"))
  assert.deepEqual(run.values, [70])
  run.range.keys(key("pagedown"))
  assert.deepEqual(run.values, [60])
  run.range.keys(key("home"))
  assert.deepEqual(run.values, [0])
  run.range.keys(key("end"))
  assert.deepEqual(run.values, [100])
  run.range.keys(key("end"))
  assert.deepEqual(run.values, [100], "the ends stay")
})

test("a modified key that is not a step is left alone", () => {
  const run = harness()
  assert.equal(run.range.keys(key("right", { ctrl: true })), false)
  assert.deepEqual(run.values, [50])
  assert.equal(run.range.keys(key("char")), false)
})

test("values are clamped and sorted, and the nearest thumb is found", () => {
  const run = harness([80, 20, 50])
  assert.deepEqual(run.range.values(), [20, 50, 80])
  assert.equal(run.range.nearestThumb(48), 1)
  assert.equal(run.range.nearestThumb(90), 2)
})

test("thumbs stacked on one value take the direction of travel", () => {
  const run = harness([50, 50])
  assert.equal(run.range.nearestThumb(80), 1, "a value past the stack takes the highest thumb")
  assert.equal(run.range.nearestThumb(20), 0, "a value before the stack takes the lowest thumb")
  assert.equal(run.range.nearestThumb(50), 0, "a value on the stack keeps the lowest thumb")
  run.range.setThumb(run.range.nearestThumb(80), 80, "item-drag", null)
  assert.deepEqual(run.values, [50, 80], "a rightward drag moves the highest thumb")
  const back = harness([50, 50])
  back.range.setThumb(back.range.nearestThumb(20), 20, "item-drag", null)
  assert.deepEqual(back.values, [20, 50], "a leftward drag moves the lowest thumb")
})

test("three thumbs stacked on one value split the same way", () => {
  const run = harness([40, 40, 40])
  assert.equal(run.range.nearestThumb(70), 2)
  assert.equal(run.range.nearestThumb(10), 0)
})

test("a fractional step and a fractional origin stay on the same grid", () => {
  assert.equal(snapToStep(0.35, 0.05, 1, 0.1), 0.35)
  assert.equal(snapToStep(0.44, 0.05, 1, 0.1), 0.45)
  assert.equal(snapToStep(0.83, 0.05, 1, 0.25), 0.8)
})

test("a negative fractional origin keeps its precision", () => {
  assert.equal(snapToStep(-0.35, -0.55, 0, 0.1), -0.35)
  assert.equal(snapToStep(-0.34, -0.55, 0, 0.1), -0.35)
})

test("the maximum is reachable when it is off the step grid", () => {
  const run = harness([90], { step: 30 })
  assert.equal(run.range.keys(key("end")), true)
  assert.deepEqual(run.values, [100])
  run.range.setThumb(0, 100, "item-press", null)
  assert.deepEqual(run.values, [100])
})

test("an endpoint-only interval still offers the off-grid maximum", () => {
  let current: readonly number[] = [0.92, 0.95]
  const range = createRange({
    min: () => 0,
    max: () => 1,
    step: () => 0.3,
    values: () => current,
    set: (next) => {
      current = next
      return true
    },
  })
  assert.equal(range.setThumb(1, 0.95, "item-press", null), true)
  assert.deepEqual(current, [0.92, 1])
})

test("a neighbor limit that falls between grid points still keeps the gap", () => {
  const run = harness([0.35, 0.5, 1], { gap: 1, step: 0.25 })
  run.range.setThumb(1, 0.62, "item-press", null)
  assert.deepEqual(run.values, [0.35, 0.75, 1])
})

test("a vertical range puts the maximum at the top in both directions", () => {
  const axis = createRange({
    min: () => 0,
    max: () => 100,
    orientation: () => "vertical",
    values: () => [0],
    set: () => true,
  })
  assert.equal(axis.cellOf(100, 11), 0)
  assert.equal(axis.cellOf(0, 11), 10)
})

test("a thumb clamps between its neighbors and their minimum gap", () => {
  const run = harness([20, 50, 80], { gap: 5 })
  run.range.setThumb(1, 95, "item-press", null)
  assert.deepEqual(run.values, [20, 75, 80])
  run.range.setThumb(1, 0, "item-press", null)
  assert.deepEqual(run.values, [20, 25, 80])
  assert.deepEqual(harness([10]).range.values(), [10])
})

test("cell coordinates map both ways on a horizontal and a vertical track", () => {
  const run = harness()
  const horizontal = { x: 10, y: 0, columns: 101, rows: 1 }
  assert.equal(run.range.cellOf(50, 101), 50)
  assert.equal(run.range.valueAtCell(60, 0, horizontal), 50)
  assert.equal(run.range.valueAtCell(10, 0, horizontal), 0)
  assert.equal(run.range.valueAtCell(110, 0, horizontal), 100)
  assert.equal(run.range.fractionOf(25), 0.25)
  const vertical = harness()
  const track = { x: 0, y: 0, columns: 1, rows: 11 }
  const axis = createRange({
    min: () => 0,
    max: () => 100,
    orientation: () => "vertical",
    values: () => [0],
    set: () => true,
  })
  assert.equal(axis.valueAtCell(0, 0, track), 100, "the top is the maximum")
  assert.equal(axis.valueAtCell(0, 10, track), 0)
  assert.equal(vertical.range.cellOf(50, 11), 5)
})

test("commit fires once for a run of changes, and not when the value came back", () => {
  const run = harness()
  run.range.commit("keyboard-step", null)
  assert.equal(run.commits.length, 0, "nothing changed")
  run.range.keys(key("right"))
  run.range.keys(key("right"))
  run.range.commit("keyboard-step", null)
  assert.equal(run.commits.length, 1)
  assert.deepEqual(run.commits[0]?.values, [52])
  assert.equal(run.commits[0]?.reason, "keyboard-step")
  run.range.commit("keyboard-step", null)
  assert.equal(run.commits.length, 1, "a commit without a change does nothing")
  run.range.keys(key("right"))
  run.range.keys(key("left"))
  run.range.commit("keyboard-step", null)
  assert.equal(run.commits.length, 1, "a change that came back does not commit")
})

test("a disabled range takes no keys or thumb changes", () => {
  const run = harness([50], { disabled: true })
  assert.equal(run.range.keys(key("right")), false)
  assert.equal(run.range.setThumb(0, 60, "item-press", null), false)
  assert.deepEqual(run.values, [50])
})

test("the pure cell helpers agree with the range's methods", () => {
  const run = harness([50], { step: 5 })
  assert.equal(fractionOfValue(25, 0, 100), 0.25)
  assert.equal(fractionOfValue(-5, 0, 100), 0)
  assert.equal(fractionOfValue(150, 0, 100), 1)
  for (const length of [1, 2, 7, 40]) {
    for (const value of [0, 1, 31, 50, 73, 100]) {
      assert.equal(cellOfValue(value, 0, 100, length), run.range.cellOf(value, length))
    }
  }
  const track = { x: 3, y: 2, columns: 9, rows: 4 }
  for (let x = 0; x < 14; x++) {
    assert.equal(
      valueAtCellValue(x, 2, track, 0, 100, 5),
      run.range.valueAtCell(x, 2, track),
      `column ${x}`,
    )
  }
})

test("a vertical pure cell reads the maximum at the top", () => {
  const track = { x: 0, y: 0, columns: 4, rows: 5 }
  assert.equal(valueAtCellValue(0, 0, track, 0, 100, 5, true), 100)
  assert.equal(valueAtCellValue(0, 4, track, 0, 100, 5, true), 0)
  assert.equal(cellOfValue(100, 0, 100, 5, true), 0)
  assert.equal(cellOfValue(0, 0, 100, 5, true), 4)
})

test("an infinite step falls back to one instead of spreading a NaN", () => {
  const broken = Number.POSITIVE_INFINITY
  assert.equal(snapToStep(4, 0, 10, broken), 4)
  assert.equal(snapToStep(4.6, 0, 10, broken), 5)
  assert.equal(stepValue(4, 1, 0, 10, broken), 5)
  assert.equal(valueAtCellValue(10, 0, { x: 0, y: 0, columns: 11, rows: 1 }, 0, 100, broken), 100)
  const run = harness([50], { step: broken })
  run.range.keys(key("right"))
  assert.deepEqual(run.values, [51])
  run.range.keys(key("pageup"))
  assert.deepEqual(run.values, [61])
})

test("a step that is not a number falls back to one", () => {
  const broken = Number.NaN
  assert.equal(snapToStep(4.6, 0, 10, broken), 5)
  assert.equal(stepValue(4, 1, 0, 10, broken), 5)
  assert.equal(snapToStep(4.6, 0, 10, 0), 5)
  assert.equal(snapToStep(4.6, 0, 10, -2), 5)
  const run = harness([50], { step: broken })
  run.range.keys(key("right"))
  assert.deepEqual(run.values, [51])
})

test("a lowest bound that is not a number falls back to zero", () => {
  const broken = Number.NaN
  assert.equal(snapToStep(4.6, broken, 10, 1), 5)
  assert.equal(snapToStep(-4, broken, 10, 1), 0)
  assert.equal(stepValue(5, 1, broken, 10, 1), 6)
  assert.equal(fractionOfValue(5, broken, 10), 0.5)
  assert.equal(cellOfValue(5, broken, 10, 11), 5)
  assert.equal(valueAtCellValue(5, 0, { x: 0, y: 0, columns: 11, rows: 1 }, broken, 10, 1), 5)
  const run = harness([50], { min: broken })
  assert.deepEqual(run.range.values(), [50])
  run.range.keys(key("home"))
  assert.deepEqual(run.values, [0])
})

test("a highest bound that is not finite collapses the range to its lowest", () => {
  const broken = Number.POSITIVE_INFINITY
  assert.equal(snapToStep(5, 0, broken, 1), 0)
  assert.equal(snapToStep(0, 0, broken, 1), 0)
  assert.equal(stepValue(5, 1, 0, broken, 1), 0)
  assert.equal(snapToStep(5, 0, Number.NEGATIVE_INFINITY, 1), 0)
  assert.equal(fractionOfValue(5, 0, broken), 0)
  assert.equal(cellOfValue(5, 0, broken, 11), 0)
  assert.equal(valueAtCellValue(5, 0, { x: 0, y: 0, columns: 11, rows: 1 }, 0, broken, 1), 0)
  const run = harness([50], { max: broken })
  assert.deepEqual(run.range.values(), [0])
  run.range.keys(key("end"))
  assert.deepEqual(run.range.values(), [0])
  assert.equal(run.range.fractionOf(5), 0)
  assert.equal(run.range.cellOf(5, 11), 0)
})

test("a value that is not a number lands on the lowest bound", () => {
  const broken = Number.NaN
  assert.equal(snapToStep(broken, 0, 10, 1), 0)
  assert.equal(stepValue(broken, 1, 0, 10, 1), 0)
  assert.equal(fractionOfValue(broken, 0, 10), 0)
  assert.equal(cellOfValue(broken, 0, 10, 11), 0)
  assert.equal(valueAtCellValue(broken, 0, { x: 0, y: 0, columns: 11, rows: 1 }, 0, 10, 1), 0)
  assert.equal(snapToStep(Number.POSITIVE_INFINITY, 0, 10, 1), 10)
  assert.equal(snapToStep(Number.NEGATIVE_INFINITY, 0, 10, 1), 0)
  const pair = harness([broken, 80, 20])
  assert.deepEqual(pair.range.values(), [0, 20, 80])
  const run = harness([broken], { gap: 2 })
  assert.deepEqual(run.range.values(), [0])
  assert.equal(run.range.nearestThumb(broken), 0)
  run.range.setThumb(0, broken, "item-press", null)
  assert.deepEqual(run.range.values(), [0])
  run.range.commit("item-press", null)
  assert.equal(run.commits.length, 0)
})

test("a track that is not a finite number of cells keeps the cell at zero", () => {
  assert.equal(cellOfValue(5, 0, 10, Number.NaN), 0)
  assert.equal(cellOfValue(5, 0, 10, Number.POSITIVE_INFINITY), 0)
})

test("a span wider than a double keeps its middle in the middle", () => {
  const most = Number.MAX_VALUE
  const track = { x: 0, y: 0, columns: 11, rows: 1 }
  assert.equal(fractionOfValue(-most, -most, most), 0)
  assert.equal(fractionOfValue(0, -most, most), 0.5)
  assert.equal(fractionOfValue(most / 2, -most, most), 0.75)
  assert.equal(fractionOfValue(most, -most, most), 1)
  assert.equal(cellOfValue(0, -most, most, 11), 5)
  assert.equal(snapToStep(0, -most, most, 1), 0)
  assert.equal(snapToStep(1e308, -most, most, 1), 1e308)
  assert.equal(valueAtCellValue(0, 0, track, -most, most, 1), -most)
  assert.equal(valueAtCellValue(5, 0, track, -most, most, 1), 0)
  assert.equal(valueAtCellValue(10, 0, track, -most, most, 1), most)
  const run = createRange({
    min: () => -most,
    max: () => most,
    step: () => 1,
    values: () => [0],
    set: () => true,
  })
  assert.equal(run.fractionOf(0), 0.5)
  assert.equal(run.cellOf(0, 11), 5)
  assert.equal(run.valueAtCell(5, 0, track), 0)
})

test("a step too small to divide the span keeps the value itself", () => {
  const smallest = Number.MIN_VALUE
  assert.equal(snapToStep(0.5, 0, 1, smallest), 0.5)
  assert.equal(snapToStep(0.9, 0, 1, smallest), 0.9)
  assert.equal(stepValue(0.5, 0.25, 0, 1, smallest), 0.75)
  const single = harness([0.5], { step: smallest })
  single.range.keys(key("right"))
  assert.deepEqual(single.values, [0.5 + smallest])
  assert.equal(snapToStep(1e308, -Number.MAX_VALUE, Number.MAX_VALUE, smallest), 1e308)
})

test("a gap narrower than the rounding precision still holds", () => {
  const gap = 1e-13
  const run = harness([0, gap], { step: gap, gap: 1, max: 1 })
  assert.equal(run.range.setThumb(1, 0, "item-drag", null), false)
  assert.deepEqual(run.values, [0, gap])
  assert.equal(run.range.setThumb(0, gap, "item-drag", null), false)
  assert.deepEqual(run.values, [0, gap])
  const moved = harness([0], { step: gap, max: 1 })
  moved.range.keys(key("right"))
  assert.deepEqual(moved.values, [gap], "a key still moves on a grid of a tenth of a picometre")
  const stacked = harness([0, gap], { step: gap, max: 1 })
  assert.equal(stacked.range.setThumb(1, 0, "item-drag", null), true)
  assert.deepEqual(stacked.values, [0, 0], "a gap of zero steps allows the stack")
})

test("a step as wide as the range snaps on the grid, not on the overflow", () => {
  const most = Number.MAX_VALUE
  assert.equal(snapToStep(most / 4, -most, most, most), 0)
  assert.equal(snapToStep(0, -most, most, most), 0)
  assert.equal(snapToStep(-most / 4, -most, most, most), 0)
  assert.equal(snapToStep(most / 2, -most, most, most), most)
  const halved = snapToStep(most / 2, -most, most, most * 0.75)
  assert.equal(Math.abs(halved - most / 2) <= most * Number.EPSILON * 4, true, `${halved}`)
})

test("thumbs stacked on a decimal value do not move on their own", () => {
  const run = harness([0.3, 0.3], { step: 0.1 })
  assert.equal(run.range.setThumb(1, 0.3, "item-drag", null), false)
  assert.deepEqual(run.values, [0.3, 0.3])
  assert.equal(run.range.setThumb(0, 0.3, "item-drag", null), false)
  assert.equal(run.range.setThumb(1, 0.30000000000000004, "item-drag", null), false)
  assert.deepEqual(run.values, [0.3, 0.3])
  run.range.commit("item-drag", null)
  assert.equal(run.commits.length, 0, "a thumb that did not move commits nothing")
  assert.equal(run.range.setThumb(1, 0.4, "item-drag", null), true)
  assert.deepEqual(run.values, [0.3, 0.4])
  run.range.commit("item-drag", null)
  assert.equal(run.commits.length, 1)
})

test("the ends stay reachable when a gap only holds against a neighbor", () => {
  const home = harness([20, 80], { gap: 5 })
  home.range.keys(key("home"), 0)
  assert.deepEqual(home.values, [0, 80], "Home takes the first thumb to the lowest bound")
  const end = harness([20, 80], { gap: 5 })
  end.range.keys(key("end"), 1)
  assert.deepEqual(end.values, [20, 100], "End takes the last thumb to the highest bound")
  const pushed = harness([20, 80], { gap: 5 })
  pushed.range.setThumb(0, 100, "item-drag", null)
  assert.deepEqual(pushed.values, [75, 80], "a neighbor still holds the gap")
})

test("a gap that lands on the next decimal does not move a thumb on its own", () => {
  const run = harness([0.2, 0.3], { step: 0.1, gap: 1 })
  assert.equal(run.range.setThumb(1, 0.3, "item-drag", null), false)
  assert.deepEqual(run.values, [0.2, 0.3])
  run.range.commit("item-drag", null)
  assert.equal(run.commits.length, 0, "a thumb that did not move commits nothing")
  assert.equal(run.range.setThumb(0, 0.4, "item-drag", null), false)
  assert.deepEqual(run.values, [0.2, 0.3], "the gap stops the lower thumb at 0.2")
  assert.equal(run.range.setThumb(1, 0.4, "item-drag", null), true)
  assert.deepEqual(run.values, [0.2, 0.4])
})

test("a gap keeps its size next to an end that is off the grid", () => {
  const right = harness([0, 2.8], { step: 1, gap: 1, max: 2.8 })
  assert.equal(right.range.setThumb(0, 100, "item-drag", null), true)
  assert.deepEqual(right.values, [1, 2.8])
  assert.equal((right.values[1] ?? 0) - (right.values[0] ?? 0) >= 1, true, "the gap holds")
  const left = harness([0, 2.8], { step: 1, gap: 1, max: 2.8 })
  left.range.setThumb(1, 0, "item-drag", null)
  assert.deepEqual(left.values, [0, 1])
})

test("a gap keeps its size on a scale below a femtounit", () => {
  const run = harness([0, 2.8e-15], { step: 1e-15, gap: 1, max: 2.8e-15 })
  assert.equal(run.range.setThumb(0, 1, "item-drag", null), true)
  assert.deepEqual(run.values, [1e-15, 2.8e-15])
})

test("a gap that lands on a neighbor from the other side does not move a thumb", () => {
  const run = harness([0, 0.3], { step: 0.1, gap: 3, min: -1, max: 1 })
  assert.equal(run.range.setThumb(0, 0, "item-drag", null), false)
  assert.deepEqual(run.values, [0, 0.3])
  run.range.commit("item-drag", null)
  assert.equal(run.commits.length, 0, "a thumb that did not move commits nothing")
  assert.equal(run.range.setThumb(1, 0.3, "item-drag", null), false)
  assert.deepEqual(run.values, [0, 0.3])
})

test("an infinite or broken cell lands on the end it points at", () => {
  const track = { x: 0, y: 0, columns: 11, rows: 1 }
  assert.equal(valueAtCellValue(Number.POSITIVE_INFINITY, 0, track, 0, 100, 1), 100)
  assert.equal(valueAtCellValue(Number.NEGATIVE_INFINITY, 0, track, 0, 100, 1), 0)
  assert.equal(valueAtCellValue(Number.NaN, 0, track, 0, 100, 1), 0)
  assert.equal(
    valueAtCellValue(Number.POSITIVE_INFINITY, 0, track, -Number.MAX_VALUE, Number.MAX_VALUE, 1),
    Number.MAX_VALUE,
  )
  const rows = { x: 0, y: 0, columns: 1, rows: 11 }
  const vertical = createRange({
    min: () => 0,
    max: () => 100,
    orientation: () => "vertical",
    values: () => [0],
    set: () => true,
  })
  assert.equal(vertical.valueAtCell(0, Number.POSITIVE_INFINITY, rows), 0)
  assert.equal(vertical.valueAtCell(0, Number.NEGATIVE_INFINITY, rows), 100)
  assert.equal(vertical.valueAtCell(0, Number.NaN, rows), 0)
})

/** The thumbs are finite, sorted and inside the bounds. */
function assertThumbs(values: readonly number[], low: number, high: number, where: string) {
  for (let index = 0; index < values.length; index++) {
    const value = values[index] ?? 0
    assert.equal(Number.isFinite(value), true, `${where}: ${value} is not finite`)
    assert.equal(
      value >= low && value <= high,
      true,
      `${where}: ${value} is outside [${low}, ${high}]`,
    )
    if (index > 0) {
      assert.equal(
        value >= (values[index - 1] ?? 0),
        true,
        `${where}: ${values.join()} is unsorted`,
      )
    }
  }
}

/**
 * Every thumb sits on the step grid, or on an end the grid stops short of, and keeps the gap.
 * A gap below the resolution of the values around it cannot be stored, so it is not asserted.
 */
function assertGrid(
  values: readonly number[],
  low: number,
  high: number,
  size: number,
  gap: number,
  where: string,
) {
  for (let index = 0; index < values.length; index++) {
    const value = values[index] ?? 0
    const previous = values[index - 1] ?? 0
    const steps = (value - low) / size
    if (Number.isFinite(steps) && value !== low && value !== high) {
      const off = Math.abs(steps - Math.round(steps))
      const reach = (4 * Number.EPSILON * Math.max(Math.abs(value), Math.abs(low))) / size
      assert.equal(off <= 1e-9 + reach, true, `${where}: ${value} is ${off} steps off grid`)
    }
    if (index > 0 && gap > 0) {
      const resolution = 4 * Number.EPSILON * Math.max(Math.abs(value), Math.abs(previous), gap)
      if (gap > resolution) {
        const nearby = value - previous
        assert.equal(
          nearby >= gap - resolution,
          true,
          `${where}: ${nearby} is under the ${gap} gap`,
        )
      }
    }
  }
}

test("random ranges keep every thumb finite, sorted, in range, on the grid and apart", () => {
  const steps = [
    1,
    0.1,
    0.25,
    3,
    5,
    30,
    0.3,
    7,
    1e-13,
    Number.MIN_VALUE,
    0,
    -1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ]
  const lows = [
    0,
    10,
    -50,
    0.05,
    -0.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ]
  const highs = [100, 0, 1, 10, -20, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]
  const broken = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]
  const names: KeyName[] = ["left", "right", "up", "down", "pageup", "pagedown", "home", "end"]
  let state = 20260113
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T
  for (let round = 0; round < 600; round++) {
    const min = pick(lows)
    const max = pick(highs)
    const step = pick(steps)
    const between = pick([0, 0, 1, 2, 5, Number.NaN, Number.POSITIVE_INFINITY])
    const low = Number.isFinite(min) ? min : 0
    const high = Number.isFinite(max) && max > low ? max : low
    const size = Number.isFinite(step) && step > 0 ? step : 1
    const gapSteps = Number.isFinite(between) && between > 0 ? between : 0
    const start: number[] = []
    let at = 0
    for (let index = 0; index < 1 + Math.floor(random() * 3); index++) {
      if (at * size > high - low) {
        break
      }
      start.push(Math.min(high, low + at * size))
      at += gapSteps + 1 + Math.floor(random() * 3)
    }
    const strict = random() >= 0.25
    const given = strict ? start : [pick(broken), ...start]
    let current: readonly number[] = given
    let stored = false
    const commits: (readonly number[])[] = []
    const range = createRange({
      min: () => min,
      max: () => max,
      step: () => step,
      minStepsBetween: () => between,
      values: () => current,
      set: (next) => {
        current = next
        stored = true
        return true
      },
      onCommit: (next) => commits.push(next),
    })
    const where = `round ${round} [${min}, ${max}] step ${step} gap ${between}`
    assertThumbs(range.values(), low, high, where)
    for (let turn = 0; turn < 1 + Math.floor(random() * 4); turn++) {
      const seen = commits.length
      for (let action = 0; action < 1 + Math.floor(random() * 4); action++) {
        if (random() < 0.5) {
          const index = Math.floor(random() * Math.max(1, current.length))
          const spread = high > low ? (high - low) * 2 : 0
          const target = random() < 0.2 ? pick(broken) : low - spread / 2 + random() * spread
          range.setThumb(index, target, "item-drag", null)
        } else {
          range.keys(key(pick(names), { shift: random() < 0.3, alt: random() < 0.3 }))
        }
        assertThumbs(range.values(), low, high, `${where} after ${turn}.${action}`)
        if (stored) {
          assertThumbs(current, low, high, `${where} stored after ${turn}.${action}`)
          if (strict) {
            const gap = gapSteps * size
            assertGrid(current, low, high, size, gap, `${where} after ${turn}.${action}`)
          }
        }
      }
      range.commit("item-drag", null)
      range.commit("item-drag", null)
      assert.equal(
        commits.length - seen <= 1,
        true,
        `${where}: ${commits.length - seen} commits for one turn`,
      )
      for (let index = seen; index < commits.length; index++) {
        assertThumbs(commits[index] ?? [], low, high, `${where} committed`)
      }
    }
    const columns = 1 + Math.floor(random() * 12)
    const track = { x: 3, y: 2, columns, rows: 1 + Math.floor(random() * 6) }
    const atCell = range.valueAtCell(3 + Math.floor(random() * (columns + 1)), 2, track)
    assert.equal(Number.isFinite(atCell), true, `${where}: cell value ${atCell} is not finite`)
    assert.equal(atCell >= low && atCell <= high, true, `${where}: cell value ${atCell}`)
    const cell = range.cellOf(pick(broken), columns)
    assert.equal(Number.isFinite(cell) && cell >= 0 && cell < columns, true, `${where}: ${cell}`)
    const fraction = range.fractionOf(pick(broken))
    assert.equal(
      Number.isFinite(fraction) && fraction >= 0 && fraction <= 1,
      true,
      `${where}: ${fraction}`,
    )
  }
})
