import { matchesShortcut, type Key } from "../terminal/keys.ts"
import {
  breaksBetweenCodes,
  clusterAt,
  clusterBoundary,
  clusterEnd,
  clusterWidth,
  isBreakingSpaceCode,
  widthOf,
} from "../text/text.ts"

/**
 * A line of text being edited, and where the cursor is in it: a UTF-16 index, always between
 * two characters as people see them.
 * @experimental
 */
interface TextEditingState {
  value: string
  cursor: number
  /** The other end of the selection. Omit it to leave selection off. */
  anchor?: number
}

/** Why an edit happened. @experimental */
type TextEditReason = "input-change" | "cursor"

function after(text: string, index: number) {
  return index >= text.length ? text.length : clusterEnd(clusterAt(text, index))
}

function textBoundary(text: string, index: number) {
  index = Math.max(0, Math.min(text.length, index))
  if (index === text.length || text.charCodeAt(index) < 0x80) {
    return index
  }
  let at = text.lastIndexOf("\n", index - 1) + 1
  while (at < index) {
    const next = clusterEnd(clusterAt(text, at))
    if (next > index) {
      break
    }
    at = next
  }
  return at
}

function isWordChar(char: string) {
  return char !== "" && !/\s/.test(char) && !/[.,;:!?'"()[\]{}<>/\\|`~@#$%^&*+=-]/.test(char)
}

function wordAfter(text: string, index: number, end: number) {
  let at = index
  while (at < end && !isWordChar(text[at] ?? "")) {
    at = after(text, at)
  }
  while (at < end && isWordChar(text[at] ?? "")) {
    at = after(text, at)
  }
  return at
}

// One walk of the clusters up to the cursor: the word before it, in time linear in the line.
function wordBefore(text: string, index: number, line: number) {
  let at = line
  let start = line
  let ended = line
  let word = false
  while (at < index && at < text.length) {
    const next = isWordChar(text[at] ?? "")
    if (next && !word) {
      start = at
    } else if (!next && word) {
      ended = start
    }
    word = next
    at = clusterEnd(clusterAt(text, at))
  }
  return word ? start : ended
}

function editLine(state: TextEditingState, key: Key, multiline: boolean) {
  const { value } = state
  const cursor = Math.max(0, Math.min(value.length, state.cursor))
  const anchor = Math.max(0, Math.min(value.length, state.anchor ?? cursor))
  const selected = anchor !== cursor
  const move = (to: number) => ({ value, cursor: to, reason: "cursor" as TextEditReason })
  function replace(text: string, other = anchor) {
    const start = Math.min(cursor, other)
    const edited = value.slice(0, start) + text + value.slice(Math.max(cursor, other))
    return {
      value: edited,
      cursor: clusterBoundary(edited, start + text.length),
      reason: "input-change" as TextEditReason,
    }
  }
  function remove(to: number) {
    return selected || to !== cursor ? replace("", selected ? anchor : to) : null
  }

  const { name, text, ctrl, alt, shift } = key
  const word = ctrl || alt
  if (name === "paste") {
    const paste = multiline
      ? text.replace(/\r\n|\r/g, "\n").replace(/\t/g, "  ")
      : text.replace(/\r\n|\r|\n|\t/g, " ")
    return selected && !paste ? null : replace(paste)
  }
  if (
    multiline &&
    (name === "enter" || name === "newline" || (ctrl && matchesShortcut(key, "ctrl+j")))
  ) {
    return replace("\n")
  }
  if (name === "char" && !word) {
    return replace(text)
  }
  if (selected && !shift && !word && (name === "left" || name === "right")) {
    return move(name === "left" ? Math.min(cursor, anchor) : Math.max(cursor, anchor))
  }

  const control = name === "char" && ctrl && !alt ? text : ""
  const option = name === "char" && alt && !ctrl ? text : ""
  const start = multiline && cursor > 0 ? value.lastIndexOf("\n", cursor - 1) + 1 : 0
  const newline = multiline ? value.indexOf("\n", cursor) : -1
  const end = newline < 0 ? value.length : newline
  if (name === "home" || control === "a") {
    return move(start)
  }
  if (name === "end" || control === "e") {
    return move(end)
  }
  if (name === "delete" || control === "d") {
    return remove(after(value, cursor))
  }
  if (control === "u" || control === "k") {
    return remove(control === "u" ? start : end)
  }
  if (name === "left" || name === "backspace" || control === "w" || option === "b") {
    const to =
      word && (cursor > start || option === "b")
        ? wordBefore(value, cursor, start)
        : textBoundary(value, cursor - 1)
    return name === "left" || option === "b" ? move(to) : remove(to)
  }
  if (name === "right" || option === "f" || option === "d") {
    const to =
      word && (cursor < end || name !== "right")
        ? wordAfter(value, cursor, end)
        : after(value, cursor)
    return option === "d" ? remove(to) : move(to)
  }
  return null
}

function editText(state: TextEditingState, key: Key) {
  return editLine(state, key, false)
}

/**
 * Edits a line of text the way a shell does: arrows and Home/End, Alt or Ctrl with the arrows by
 * word, Ctrl+A, Ctrl+E, Ctrl+U, Ctrl+K, Ctrl+W, Alt+Backspace, Alt+D and Ctrl+D. A paste lands
 * whole, with its line breaks as spaces. Null when the key isn't an edit.
 * @experimental
 */
function createTextEditing() {
  return { edit: editText }
}

/** One drawn row of multiline text: `value` from `start` to `end`, without its line break. @experimental */
interface TextRow {
  start: number
  end: number
}

/** A multiline edit's text, cursor and the column Up and Down keep to. @experimental */
interface MultilineEditingState extends TextEditingState {
  /** The column Up and Down keep to, or -1 to take it from the cursor on the next move. */
  goal: number
}

/**
 * The rows `value` takes `columns` wide: one per line, and lines longer than that wrapped after
 * their last space that fits or beside a Chinese or Japanese character, or anywhere in a word
 * longer than a row. A space where a row ends stays on it, past the edge, so every index of the
 * text is on a row. `out`, when given, is the array to fill and return.
 * @experimental
 */
function wrapTextRows(value: string, columns: number, out: TextRow[] = [], ambiguousWidth = 1) {
  out.length = 0
  const room = Math.max(1, columns)
  let start = 0
  while (true) {
    const newline = value.indexOf("\n", start)
    const stop = newline < 0 ? value.length : newline
    // A line of ASCII only breaks at spaces: no CJK letter, glue or joiner is ASCII.
    let plain = true
    for (let index = start; index < stop; index++) {
      if (value.charCodeAt(index) >= 0x80) {
        plain = false
        break
      }
    }
    let rowStart = start
    let used = 0
    let breakAt = -1
    let previousFirst = 0
    let previousLast = 0
    let previousWide = false
    let at = start
    while (at < stop) {
      const packed = clusterAt(value, at, ambiguousWidth)
      const end = clusterEnd(packed)
      const width = clusterWidth(packed)
      const unit = value.charCodeAt(at)
      const space = end === at + 1 && isBreakingSpaceCode(unit)
      let wide = false
      let first = unit
      if (!plain) {
        wide = end > at + 1 || unit >= 0x80
        first = wide ? (value.codePointAt(at) ?? 0) : unit
        if (!space && at > rowStart && used > 0 && (wide || previousWide)) {
          if (breaksBetweenCodes(previousFirst, previousLast, first)) {
            breakAt = at
          }
        }
      }
      // A row keeps one space past its edge, so every index is on a row; the spaces after that
      // one start the next row, so a run of them never draws past the room.
      if (used + width > room && at > rowStart && (!space || used > room)) {
        const cut = breakAt > rowStart ? breakAt : at
        out.push({ start: rowStart, end: cut })
        used = widthOf(value.slice(cut, at), ambiguousWidth)
        rowStart = cut
        breakAt = -1
      }
      used += width
      at = end
      if (space) {
        breakAt = at
        previousWide = false
      } else if (!plain) {
        previousWide = wide
        previousFirst = first
        previousLast = wide ? value.charCodeAt(end - 1) : unit
      }
    }
    out.push({ start: rowStart, end: stop })
    if (newline < 0) {
      return out
    }
    start = newline + 1
  }
}

/** The row the cursor is on: at a wrap, the start of the next. @experimental */
function textRowOf(rows: readonly TextRow[], cursor: number) {
  let found = 0
  for (let index = 0; index < rows.length; index++) {
    if ((rows[index]?.start ?? 0) <= cursor) {
      found = index
    }
  }
  return found
}

/** The index in `row` nearest to `column`, without passing it. @experimental */
function textIndexAt(value: string, row: TextRow, column: number, ambiguousWidth = 1) {
  return indexAtColumn(value, column, ambiguousWidth, row.start, row.end)
}

function indexAtColumn(
  value: string,
  column: number,
  ambiguousWidth: number,
  at = 0,
  end = value.length,
  extend = false,
) {
  let used = 0
  // A wrapped row's end is the next row's start, so stop before it. A row that ends at a
  // newline or at the end of the text keeps its end.
  const stayOnRow = !extend && end < value.length && value.charCodeAt(end) !== 10
  while (at < end) {
    const packed = clusterAt(value, at, ambiguousWidth)
    const width = clusterWidth(packed)
    if (used + width > column || (stayOnRow && clusterEnd(packed) === end)) {
      break
    }
    used += width
    at = clusterEnd(packed)
  }
  return at
}

function multilineEditing(layout: (value: string, columns: number, width: number) => TextRow[]) {
  /** Whether the cursor is on the first or last visual row, so history may take the key. */
  function atEdge(
    value: string,
    cursor: number,
    columns: number,
    direction: "up" | "down",
    ambiguousWidth = 1,
  ) {
    const rows = layout(value, columns, ambiguousWidth)
    const at = textRowOf(rows, Math.max(0, Math.min(value.length, cursor)))
    return direction === "up" ? at === 0 : at === rows.length - 1
  }

  function edit(state: MultilineEditingState, columns: number, key: Key, ambiguousWidth = 1) {
    const vertical = !key.ctrl && !key.alt && (!key.shift || state.anchor !== undefined)
    if (!vertical || (key.name !== "up" && key.name !== "down")) {
      const next = editLine(state, key, true)
      return next ? { ...next, goal: -1 } : null
    }
    const { value, goal } = state
    const cursor = Math.max(0, Math.min(value.length, state.cursor))
    const rows = layout(value, columns, ambiguousWidth)
    const at = textRowOf(rows, cursor)
    const row = rows[key.name === "up" ? at - 1 : at + 1]
    if (!row) {
      return null
    }
    const stuck =
      goal < 0 ? widthOf(value.slice(rows[at]?.start ?? 0, cursor), ambiguousWidth) : goal
    return {
      value,
      cursor: textIndexAt(value, row, stuck, ambiguousWidth),
      goal: stuck,
      reason: "cursor" as TextEditReason,
    }
  }

  return { edit, atEdge }
}

/**
 * Edits wrapped multiline text: Up and Down keep a goal column across visual rows and line
 * breaks, the arrows and Backspace and Delete cross line breaks, Enter starts a line, a paste
 * keeps its breaks, and every single-line shell shortcut works inside a line.
 * @experimental
 */
function createMultilineEditing() {
  return multilineEditing((value, columns, width) => wrapTextRows(value, columns, [], width))
}

export {
  createMultilineEditing,
  createTextEditing,
  editText,
  indexAtColumn,
  multilineEditing,
  type MultilineEditingState,
  textBoundary,
  type TextEditingState,
  type TextEditReason,
  textIndexAt,
  textRowOf,
  type TextRow,
  wrapTextRows,
}
