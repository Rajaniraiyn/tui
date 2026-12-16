import { type Frame, text } from "../app/frame.ts"
import { mergeStyles } from "../app/theme.ts"
import { capturePointer, releasePointer } from "../behaviors/capture.ts"
import { textBoundary } from "../behaviors/text-editing.ts"
import type { Rect } from "../cells/cells.ts"
import type { StyleInput } from "../cells/style.ts"
import type { RootProps, Part } from "../primitive/primitive.ts"
import type { Key } from "../terminal/keys.ts"
import { clusterAt, clusterEnd, clusterWidth } from "../text/text.ts"

type TextSource = string | readonly string[]

interface TextSelection {
  frame: Frame
  rect: Rect
  generation: number
  capture: Frame["captureKey"]
  source: TextSource
  anchor: number
  anchorLine: number
  anchorText: string
  cursorText: string
  firstLine: number
  lastLine: number
  start: number
  end: number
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
  selection.anchor = -1
  selection.anchorText = ""
}

function extendSelection<State extends TextCursor>(
  state: State,
  selection: TextSelection,
  cursor: number,
  line: number,
) {
  if (selection.anchor < 0) {
    selection.anchor = state.cursor
    selection.anchorLine = state.line
    selection.anchorText = lineAt(selection.source, state.line)
  }
  const forward =
    selection.anchorLine < line || (selection.anchorLine === line && selection.anchor <= cursor)
  selection.firstLine = forward ? selection.anchorLine : line
  selection.lastLine = forward ? line : selection.anchorLine
  selection.start = forward ? selection.anchor : cursor
  selection.end = forward ? cursor : selection.anchor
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
    if (extend) {
      extendSelection(state, selection, cursor, line)
    } else {
      clearSelection(selection)
    }
    selection.cursorText = lineAt(selection.source, line)
  }
  state.line = line
  state.cursor = cursor
  state.goal = goal
}

function hasSelection(selection: TextSelection | null) {
  return (
    selection !== null &&
    selection.generation === selection.frame.generation &&
    selection.anchor >= 0 &&
    (selection.firstLine !== selection.lastLine || selection.start !== selection.end)
  )
}

function selectedText(selection: TextSelection | null) {
  if (!selection || !hasSelection(selection)) {
    return ""
  }
  const { source, firstLine, lastLine, start, end } = selection
  if (firstLine === lastLine) {
    return lineAt(source, firstLine).slice(start, end)
  }
  const lines = [lineAt(source, firstLine).slice(start)]
  for (let line = firstLine + 1; line < lastLine; line++) {
    lines.push(lineAt(source, line))
  }
  lines.push(lineAt(source, lastLine).slice(0, end))
  return lines.join("\n")
}

function selectionKey(selection: TextSelection | null, key: Key) {
  if (!selection || selection.generation !== selection.frame.generation) {
    return false
  }
  if (key.name === "escape" && !key.alt && !key.ctrl) {
    const dragging = selection.capture && selection.capture === selection.frame.captureKey
    if (dragging || hasSelection(selection)) {
      clearSelection(selection)
      return true
    }
  }
  if (
    key.name === "char" &&
    key.text === "c" &&
    key.ctrl &&
    !key.alt &&
    !key.shift &&
    hasSelection(selection)
  ) {
    if (!selection.frame.keysFirstAllowed) {
      selection.frame.copy(selectedText(selection))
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
  if (state.selection?.cursorText !== current) {
    state.cursor = textBoundary(current, state.cursor)
    state.goal = -1
  }
  const selection = (state.selection ??= {
    frame,
    rect,
    source,
    generation: frame.generation,
    capture: null,
    anchor: -1,
    anchorLine: 0,
    anchorText: "",
    cursorText: current,
    firstLine: 0,
    lastLine: 0,
    start: 0,
    end: 0,
    style: 0,
  })
  if (
    !part.focused ||
    selection.generation < frame.generation - 1 ||
    selection.cursorText !== current ||
    (selection.anchor >= 0 &&
      ((typeof source !== "string" && selection.lastLine >= source.length) ||
        selection.anchorText !== lineAt(source, selection.anchorLine)))
  ) {
    clearSelection(selection)
  }
  selection.generation = frame.generation
  selection.rect = rect
  selection.source = source
  selection.cursorText = current
  if (hasSelection(selection)) {
    const highlight = part.theme.selection
    selection.style = frame.styles.style(style ? mergeStyles(style, highlight) : highlight)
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
  let dragging = false
  capturePointer(
    frame,
    (key) => {
      const mouse = key.mouse
      if (!mouse || selection.generation !== frame.generation) {
        clearSelection(selection)
        return false
      }
      if (mouse.action === "drag") {
        dragging = true
      }
      if (dragging && mouse.action !== "move") {
        drag(mouse.x, mouse.y, selection.rect)
      }
      if (mouse.action === "release") {
        selection.capture = null
      }
      return true
    },
    { onCancel: () => clearSelection(selection) },
  )
  selection.capture = frame.captureKey
}

function highlightSelection(
  selection: TextSelection | null,
  y: number,
  start: number,
  end: number,
  line = 0,
) {
  if (
    !selection ||
    !hasSelection(selection) ||
    line < selection.firstLine ||
    line > selection.lastLine
  ) {
    return
  }
  const from = line === selection.firstLine ? Math.max(start, selection.start) : start
  const to = line === selection.lastLine ? Math.min(end, selection.end) : end
  const { rect, frame } = selection
  const cells = frame.cells
  const value = lineAt(selection.source, line)
  const newline = line < selection.lastLine || (selection.end > end && value.charCodeAt(end) === 10)
  if (from > to || (from === to && !newline) || y < 0 || y >= cells.rows) {
    return
  }
  const right = Math.min(cells.columns, rect.x + rect.columns)
  let x = rect.x
  let left = -1
  let last = -1
  let at = start
  while (at < to && x < right) {
    const packed = clusterAt(value, at, cells.ambiguousWidth)
    const width = clusterWidth(packed)
    if (x + width > right) {
      break
    }
    if (at >= from && x >= 0 && left < 0) {
      left = x
    }
    last = x
    x += width
    at = clusterEnd(packed)
  }
  if (newline || at < to) {
    if (x < right) {
      text(frame, x, y, " ", selection.style, rect)
    } else if (left < 0) {
      left = last
    }
  }
  if (left >= 0) {
    const row = y * cells.columns
    cells.styles.fill(selection.style, row + left, row + x)
  }
}

export {
  hasSelection,
  highlightSelection,
  moveCursor,
  prepareSelection,
  selectedText,
  selectionKey,
  startSelection,
  textCursor,
  type TextCursor,
  type TextSelection,
}
