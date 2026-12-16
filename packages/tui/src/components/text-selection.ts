import { type Frame, text } from "../app/frame.ts"
import { mergeStylesInto } from "../app/theme.ts"
import { capturePointer, releasePointer } from "../behaviors/capture.ts"
import { textBoundary } from "../behaviors/text-editing.ts"
import type { Rect } from "../cells/cells.ts"
import type { StyleInput } from "../cells/style.ts"
import type { Part, RootProps } from "../primitive/primitive.ts"
import { type Key, matchesShortcut } from "../terminal/keys.ts"
import { clusterAt, clusterEnd, clusterWidth, isBreakingSpaceCode } from "../text/text.ts"

type TextSource = string | readonly string[]

interface TextPoint {
  line: number
  cursor: number
}

interface TextSelection {
  frame: Frame
  rect: Rect
  generation: number
  capture: Frame["captureKey"]
  source: TextSource
  anchor: TextPoint
  anchorText: string
  cursorText: string
  highlight: StyleInput
  style: number
}

function textCursor(initial = "") {
  return {
    cursor: initial.length,
    line: 0,
    goal: -1,
    selection: null as TextSelection | null,
  }
}

type TextCursor = ReturnType<typeof textCursor>

function lineAt(source: TextSource, line: number) {
  return typeof source === "string" ? source : (source[line] ?? "")
}

function clearSelection(selection: TextSelection) {
  if (selection.capture && selection.frame.captureKey === selection.capture) {
    releasePointer(selection.frame)
  }
  selection.capture = null
  selection.anchor.cursor = -1
  selection.anchorText = ""
}

function moveCursor<State extends TextCursor>(
  state: State,
  cursor: number,
  extend: boolean,
  line = 0,
  goal = -1,
) {
  const selection = state.selection
  if (selection) {
    if (!extend) {
      clearSelection(selection)
    } else if (selection.anchor.cursor < 0) {
      selection.anchor.cursor = state.cursor
      selection.anchor.line = state.line
      selection.anchorText = lineAt(selection.source, state.line)
    }
    selection.cursorText = lineAt(selection.source, line)
  }
  state.line = line
  state.cursor = cursor
  state.goal = goal
}

function liveSelection<State extends TextCursor>(state: State) {
  const selection = state.selection
  return selection && selection.generation === selection.frame.generation ? selection : null
}

function activeSelection<State extends TextCursor>(state: State) {
  const selection = liveSelection(state)
  if (!selection || selection.anchor.cursor < 0) {
    return null
  }
  const { line, cursor } = selection.anchor
  return line === state.line && cursor === state.cursor ? null : selection
}

function before<State extends TextCursor>(a: TextPoint, b: State) {
  return a.line < b.line || (a.line === b.line && a.cursor < b.cursor)
}

function selectedText<State extends TextCursor>(state: State) {
  const selection = activeSelection(state)
  if (!selection) {
    return ""
  }
  const { source, anchor } = selection
  const forward = before(anchor, state)
  const firstLine = forward ? anchor.line : state.line
  const lastLine = forward ? state.line : anchor.line
  const first = forward ? anchor.cursor : state.cursor
  const last = forward ? state.cursor : anchor.cursor
  if (firstLine === lastLine) {
    return lineAt(source, firstLine).slice(first, last)
  }
  const lines = [lineAt(source, firstLine).slice(first)]
  for (let line = firstLine + 1; line < lastLine; line++) {
    lines.push(lineAt(source, line))
  }
  lines.push(lineAt(source, lastLine).slice(0, last))
  return lines.join("\n")
}

function selectionKey<State extends TextCursor>(state: State, key: Key) {
  const selection = liveSelection(state)
  if (!selection) {
    return false
  }
  if (key.name === "escape" && !key.alt && !key.ctrl) {
    const dragging = selection.capture && selection.capture === selection.frame.captureKey
    if (dragging || activeSelection(state)) {
      clearSelection(selection)
      return true
    }
  }
  if (key.ctrl && activeSelection(state) && matchesShortcut(key, "ctrl+c")) {
    if (!selection.frame.keysFirstAllowed) {
      selection.frame.copy(selectedText(state))
    }
    return true
  }
  return false
}

function prepareSelection<
  State extends TextCursor,
  Api,
  Props extends RootProps & { selectable?: boolean },
>(
  part: Part<State, Api, Props>,
  source: TextSource,
  style: StyleInput | undefined = part.props.style,
) {
  const { state, frame, rect, props } = part
  if (
    !props.selectable ||
    props.disabled ||
    props.focusable === false ||
    rect.columns <= 0 ||
    rect.rows <= 0 ||
    (typeof source !== "string" && !source.length)
  ) {
    if (state.selection) {
      clearSelection(state.selection)
      state.selection = null
    }
    return
  }
  const current = lineAt(source, state.line)
  const changed = state.selection?.cursorText !== current
  if (changed) {
    state.cursor = textBoundary(current, state.cursor)
    state.goal = -1
  }
  const selection = (state.selection ??= {
    frame,
    rect,
    source,
    generation: frame.generation,
    capture: null,
    anchor: { line: 0, cursor: -1 },
    anchorText: "",
    cursorText: current,
    highlight: {},
    style: 0,
  })
  const anchor = selection.anchor
  if (
    !part.focused ||
    changed ||
    selection.generation < frame.generation - 1 ||
    (anchor.cursor >= 0 &&
      ((typeof source !== "string" && Math.max(state.line, anchor.line) >= source.length) ||
        selection.anchorText !== lineAt(source, anchor.line)))
  ) {
    clearSelection(selection)
  }
  selection.generation = frame.generation
  selection.rect = rect
  selection.source = source
  selection.cursorText = current
  if (activeSelection(state)) {
    const highlight = part.theme.selection
    selection.style = frame.styles.style(
      style ? mergeStylesInto(selection.highlight, style, highlight) : highlight,
    )
  }
}

function startSelection(
  selection: TextSelection | null,
  drag: (x: number, y: number, rect: Rect) => void,
) {
  if (!selection) {
    return
  }
  const frame = selection.frame
  let last: Key["mouse"]
  capturePointer(
    frame,
    (key) => {
      const mouse = key.mouse
      if (!mouse || selection.generation !== frame.generation) {
        clearSelection(selection)
        return false
      }
      if (mouse.action === "release") {
        selection.capture = null
        if (!last) {
          return true
        }
      }
      if (mouse.action !== "move" && (!last || mouse.x !== last.x || mouse.y !== last.y)) {
        last = mouse
        drag(mouse.x, mouse.y, selection.rect)
      }
      return true
    },
    { onCancel: () => clearSelection(selection) },
  )
  selection.capture = frame.captureKey
}

function drawTextRow<State extends TextCursor, Api, Props>(
  part: Part<State, Api, Props>,
  y: number,
  row: string,
  style: number | StyleInput,
  start = 0,
  line = 0,
) {
  const { state, frame, rect } = part
  const after = text(frame, rect.x, y, row, style, rect)
  const selection = activeSelection(state)
  if (!selection || y < 0 || y >= frame.cells.rows) {
    return
  }
  const { anchor } = selection
  const forward = before(anchor, state)
  const firstLine = forward ? anchor.line : state.line
  const lastLine = forward ? state.line : anchor.line
  const first = forward ? anchor.cursor : state.cursor
  const last = forward ? state.cursor : anchor.cursor
  if (line < firstLine || line > lastLine) {
    return
  }
  const end = start + row.length
  const from = line === firstLine ? Math.max(start, first) : start
  const to = line === lastLine ? Math.min(end, last) : end
  const value = lineAt(selection.source, line)
  const newline = line < lastLine || (last > end && value.charCodeAt(end) === 10)
  if (from > to || (from === to && !newline)) {
    return
  }
  const cells = frame.cells
  const right = Math.min(cells.columns, rect.x + rect.columns)
  let x = rect.x
  let left = -1
  let previous = -1
  let at = start
  if (from === start && to === end && x >= 0 && after < right) {
    left = x
    x = after
    at = end
  }
  while (at < to && x < right) {
    const packed = clusterAt(value, at, cells.ambiguousWidth)
    const width = clusterWidth(packed)
    if (x + width > right) {
      break
    }
    if (at >= from && x >= 0 && left < 0) {
      left = x
    }
    previous = x
    x += width
    at = clusterEnd(packed)
  }
  const space = from <= at && at < to && isBreakingSpaceCode(value.charCodeAt(at))
  if ((newline && at === end) || space) {
    if (x < right) {
      text(frame, x, y, " ", selection.style, rect)
    } else if (left < 0) {
      left = previous
    }
  }
  if (left >= 0) {
    const offset = y * cells.columns
    cells.styles.fill(selection.style, offset + left, offset + x)
  }
}

export {
  activeSelection,
  drawTextRow,
  liveSelection,
  moveCursor,
  prepareSelection,
  selectedText,
  selectionKey,
  startSelection,
  textCursor,
  type TextCursor,
  type TextSelection,
}
