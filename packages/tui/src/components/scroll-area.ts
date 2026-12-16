import { instanceStyle } from "../app/theme.ts"
import { text } from "../app/frame.ts"
import {
  anchoredOffset,
  type ScrollAnchor,
  scrollByKey,
  scrollIntoView,
  wheelKey,
  wheelOffset,
  wheelSteps,
} from "../behaviors/scroll.ts"
import { editText, indexAtColumn } from "../behaviors/text-editing.ts"
import type { Rect } from "../cells/cells.ts"
import {
  type ChangeDetails,
  controllable,
  definePrimitive,
  type PrimitiveContext,
  type RootProps,
} from "../primitive/primitive.ts"
import type { Key } from "../terminal/keys.ts"
import { widthOf } from "../text/text.ts"
import {
  hasSelection,
  highlightSelection,
  moveCursor,
  prepareSelection,
  selectedText,
  selectionKey,
  startSelection,
  textCursor,
  type TextCursor,
} from "./text-selection.ts"

/** @experimental */
interface ScrollAreaProps extends RootProps {
  /** The lines, drawn by `Viewport` when it's given no body. */
  lines?: readonly string[]
  /** Lets the user select and copy text drawn from `lines`. Off by default. */
  selectable?: boolean
  /** How many rows the content has, when a body draws it; the lines' count by default. */
  total?: number
  /** Whether a bar on the right shows where the view is. It does unless this is false. */
  scrollbar?: boolean
  /** The first row in view, controlled. */
  offset?: number
  defaultOffset?: number
  /** Reasons: `keyboard`, `wheel`, `imperative` or `follow`. */
  onOffsetChange?: (offset: number, details: ChangeDetails) => void
  /**
   * What the view keeps in place as its content changes. `"top"` keeps the first row; `"end"`
   * keeps the distance from the last row, so a log or chat stays where it was read while rows
   * arrive above it. `"top"` unless set.
   */
  anchor?: ScrollAnchor
  /**
   * Keeps the end in view as more arrives, while it's scrolled to the end: a log's or a
   * chat's. Scrolling up stops it until the view is back at the end.
   */
  stickToEnd?: boolean
  /** Rows a wheel report scrolls it: the app's `wheelRows`, or 3, unless set. */
  wheelRows?: number
  /** Turns the wheel into the arrow keys for this view, one row a report. False unless set. */
  wheelAsArrows?: boolean
}

function extendByKey<State extends TextCursor>(
  state: State,
  lines: readonly string[],
  key: Key,
  ambiguous: number,
) {
  if (!key.shift || !lines.length) {
    return false
  }
  const line = state.line
  const value = lines[line] ?? ""
  if (key.name === "up" || key.name === "down") {
    const target = line + (key.name === "up" ? -1 : 1)
    if (target >= 0 && target < lines.length) {
      const goal = state.goal < 0 ? widthOf(value.slice(0, state.cursor), ambiguous) : state.goal
      const next = lines[target] ?? ""
      const at = indexAtColumn(next, goal, ambiguous)
      moveCursor(state, at, true, target, goal)
    }
    return true
  }
  if (key.name !== "left" && key.name !== "right" && key.name !== "home" && key.name !== "end") {
    return false
  }
  if (key.name === "left" && state.cursor === 0 && line > 0) {
    moveCursor(state, lines[line - 1]?.length ?? 0, true, line - 1)
  } else if (key.name === "right" && state.cursor === value.length && line + 1 < lines.length) {
    moveCursor(state, 0, true, line + 1)
  } else {
    const next = editText({ value, cursor: state.cursor }, key)
    if (next) {
      moveCursor(state, next.cursor, true, line)
    }
  }
  return true
}

function createScrollArea() {
  return definePrimitive({
    name: "scroll-area",
    state: (context: PrimitiveContext<ScrollAreaProps>) => ({
      ...textCursor(),
      offset: controllable(
        context,
        "offset",
        (props) => props.offset,
        context.props().defaultOffset ?? 0,
        (props, offset, details) => props.onOffsetChange?.(offset, details),
      ),
      /** How many rows were in view when it was last drawn. */
      rows: 0,
      /** At the end, with `stickToEnd`: the offset is the end's, however many rows there are. */
      sticking: true,
      /** The first row drawn last, kept across content changes by the anchor. */
      shown: 0,
      /** The content's row count when the first row was last derived. */
      shownTotal: -1,
      /** The controlled offset last seen, to follow it when its owner changes it. */
      given: context.props().offset,
      /** The last offset reported as `follow`, so a clamp isn't reported again each frame. */
      reported: -1,
    }),
    api: (context, state) => {
      function total() {
        const props = context.props()
        return props.total ?? props.lines?.length ?? 0
      }
      function most() {
        return Math.max(0, total() - state.rows)
      }
      /** Re-derives the first row after the content or the view's height changes. */
      function settle() {
        const props = context.props()
        const count = total()
        const rows = state.rows
        const limit = Math.max(0, count - rows)
        const given = props.offset
        // The owner of a controlled offset sets it; the anchor doesn't move it.
        if (given !== undefined && given !== state.given) {
          state.given = given
          const wanted = Math.max(0, Math.min(given, limit))
          state.shown = wanted
          state.reported = wanted
          if (wanted !== given) {
            state.offset.set(wanted, "follow", null)
          }
          state.shownTotal = count
          state.sticking = wanted >= limit
          return
        }
        state.given = given
        if (props.stickToEnd && state.sticking) {
          state.shown = limit
          state.shownTotal = count
          return
        }
        if (state.shownTotal < 0) {
          const raw = state.offset.get()
          const wanted = Math.max(0, Math.min(raw, limit))
          state.shown = wanted
          state.reported = wanted
          if (wanted !== raw) {
            state.offset.set(wanted, "follow", null)
          }
          state.shownTotal = count
          state.sticking = wanted >= limit
          return
        }
        const next = anchoredOffset(
          state.shown,
          state.shownTotal,
          count,
          rows,
          props.anchor ?? "top",
        )
        if (next !== state.shown) {
          const accepted = state.offset.set(next, "follow", null)
          state.reported = next
          // A controlled offset moves only when its owner passes the new row back; a canceled
          // change leaves the view where it is.
          if (accepted && state.offset.get() === next) {
            state.shown = next
          }
        }
        state.shownTotal = count
        state.sticking = state.shown >= limit
        // The content can now end above the row a stale offset names: draw a real row.
        const clamped = Math.max(0, Math.min(state.shown, limit))
        if (clamped !== state.shown) {
          state.shown = clamped
          state.sticking = clamped >= limit
          if (state.reported !== clamped) {
            state.offset.set(clamped, "follow", null)
            state.reported = clamped
          }
        }
      }
      /** The first row in view. */
      function current() {
        settle()
        return state.shown
      }
      function scrollTo(offset: number, key: Key | null, reason = key ? "keyboard" : "imperative") {
        const before = current()
        const limit = most()
        const next = Math.max(0, Math.min(limit, offset))
        if (next !== before) {
          // The row drawn is the reference, not the stored offset: `stickToEnd` draws the end
          // without storing it. A canceled change leaves the view where it is, and the event
          // goes on to what's around it.
          if (!state.offset.set(next, reason, key)) {
            return false
          }
          // A controlled offset waits for its owner to pass the new row back, but the event is
          // taken either way: it was this view's to handle.
          if (state.offset.get() !== next) {
            return true
          }
        }
        state.shown = next
        state.reported = next
        state.shownTotal = total()
        state.sticking = next >= limit
        return current() !== before
      }
      return {
        total,
        offset: current,
        /** Whether there's text to copy, without reading it. */
        hasSelection: () => hasSelection(state.selection),
        /** The selected text, with a newline between lines. */
        selectedText: () => selectedText(state.selection),
        /** Scrolls so `offset` is the first row in view. */
        scrollTo: (offset: number) => scrollTo(offset, null),
        /** Scrolls to the end: the newest line of a log. */
        scrollToEnd: () => scrollTo(total(), null),
        /** Scrolls to the start: the first row. */
        scrollToStart: () => scrollTo(0, null),
        /** Whether the first row is in view. */
        isAtStart: () => current() === 0,
        /** Whether the last row is in view. */
        isAtEnd: () => current() >= most(),
        /** What a key does to the view, as `Viewport` does with it. True when it took the key. */
        scroll: (key: Key) => {
          const selection = state.selection
          const lines = context.props().lines
          if (selection && selection.generation === context.generation() && lines) {
            if (selectionKey(selection, key)) {
              return true
            }
            if (extendByKey(state, lines, key, selection.frame.cells.ambiguousWidth)) {
              const offset = current()
              const next = scrollIntoView(offset, state.line, state.rows, total())
              if (next !== offset) {
                scrollTo(next, key)
              }
              context.redraw()
              return true
            }
          }
          const next = scrollByKey(current(), key, state.rows, total())
          return next !== null && scrollTo(next, key)
        },
        /** What a wheel report does: `step` rows, or nothing at an end. True when it scrolled. */
        wheel: (key: Key, step: number) => {
          const ticks = wheelSteps(key)
          if (ticks === 0) {
            return false
          }
          return scrollTo(wheelOffset(current(), ticks, state.rows, total(), step), key, "wheel")
        },
      }
    },
    agent: (root) => ({
      state: { offset: root.api.offset(), rows: root.state.rows, total: root.api.total() },
      items: [],
      actions: {
        scrollTo: (args) => {
          const offset = Number(args[0])
          if (!Number.isFinite(offset)) {
            return `"${args[0] ?? ""}" isn't a row`
          }
          root.api.scrollTo(offset)
          return ""
        },
        scrollToEnd: () => {
          root.api.scrollToEnd()
          return ""
        },
      },
    }),
    slots: (slot, Root) => {
      const Viewport = slot("viewport", {
        focusable: true,
        keys: (key, viewport) => viewport.api.scroll(key),
        mouse: (key, viewport) => {
          const { state, frame, rect } = viewport
          const mouse = key.mouse
          if (
            mouse?.action !== "press" ||
            mouse.button !== "left" ||
            state.selection?.generation !== frame.generation ||
            mouse.x >= rect.x + rect.columns
          ) {
            return false
          }
          const place = (x: number, y: number, view: Rect, extend: boolean) => {
            const lines = viewport.core.props.lines
            if (!lines?.length) {
              return
            }
            const row = Math.max(0, Math.min(view.rows - 1, y - view.y))
            const line = Math.min(lines.length - 1, viewport.api.offset() + row)
            const value = lines[line] ?? ""
            const column = Math.max(0, Math.min(view.columns, x - view.x))
            const at = indexAtColumn(value, column, frame.cells.ambiguousWidth)
            moveCursor(state, at, extend, line)
          }
          place(mouse.x, mouse.y, rect, key.shift)
          startSelection(state.selection, (x, y, view) => place(x, y, view, true))
          return true
        },
        wheel: (key, viewport) => {
          const arrow = viewport.props.wheelAsArrows ? wheelKey(key) : null
          if (arrow) {
            return viewport.api.scroll(arrow)
          }
          return viewport.api.wheel(key, viewport.props.wheelRows ?? viewport.frame.wheelRows)
        },
        decorate: (viewport) => {
          const { rect } = viewport
          const total = viewport.api.total()
          viewport.state.rows = rect.rows
          if (total <= rect.rows || rect.columns < 2 || viewport.props.scrollbar === false) {
            return rect
          }
          const most = total - rect.rows
          const offset = viewport.api.offset()
          // The bar: a track, and a thumb as tall as the share in view.
          const thumb = Math.max(1, Math.round((rect.rows * rect.rows) / total))
          const top = Math.round(((rect.rows - thumb) * offset) / most)
          const x = rect.x + rect.columns - 1
          const instance = viewport.props.style
          const muted = viewport.theme.muted
          const track = viewport.frame.styles.style(
            instance ? instanceStyle(muted, instance) : muted,
          )
          const bar = instance ? viewport.frame.styles.style(instance) : 0
          for (let row = 0; row < rect.rows; row++) {
            const inThumb = row >= top && row < top + thumb
            text(
              viewport.frame,
              x,
              rect.y + row,
              inThumb ? viewport.glyphs.scrollThumb : viewport.glyphs.scrollTrack,
              inThumb ? bar : track,
              rect,
            )
          }
          return { x: rect.x, y: rect.y, columns: rect.columns - 1, rows: rect.rows }
        },
        draw: (viewport) => {
          const lines = viewport.props.lines ?? []
          const offset = viewport.api.offset()
          const { x, y, rows } = viewport.rect
          const state = viewport.state
          prepareSelection(viewport, lines)
          if (
            state.selection &&
            !hasSelection(state.selection) &&
            (state.line < offset ||
              state.line >= offset + rows ||
              state.line >= lines.length ||
              state.cursor > (lines[state.line]?.length ?? 0))
          ) {
            moveCursor(state, 0, false, Math.min(offset, lines.length - 1))
          }
          for (let row = 0; row < rows && offset + row < lines.length; row++) {
            const line = offset + row
            const value = lines[line] ?? ""
            text(viewport.frame, x, y + row, value, viewport.style, viewport.rect)
            highlightSelection(state.selection, y + row, 0, value.length, line)
          }
        },
      })
      return { Root, Viewport }
    },
  })
}

type ScrollAreaComponent = ReturnType<typeof createScrollArea>

let scrollAreaInstance: ScrollAreaComponent | undefined

function scrollAreaComponent(): ScrollAreaComponent {
  return (scrollAreaInstance ??= createScrollArea())
}

/**
 * Content taller than its view. The arrows scroll by a row, the page keys and Space by a page,
 * Home and End to either end, and the wheel by `wheelRows` rows. A bar on the right shows where
 * the view is.
 * @experimental
 */
const ScrollArea: ScrollAreaComponent = {
  Root(...args: Parameters<ScrollAreaComponent["Root"]>) {
    return scrollAreaComponent().Root(...args)
  },
  Viewport(...args: Parameters<ScrollAreaComponent["Viewport"]>) {
    return scrollAreaComponent().Viewport(...args)
  },
}

export { ScrollArea, type ScrollAreaProps }
