import { text } from "../app/frame.ts"
import { instanceStyle } from "../app/theme.ts"
import { scrollIntoView } from "../behaviors/scroll.ts"
import {
  createMultilineEditing,
  textIndexAt,
  textRowOf,
  type TextRow,
  wrapTextRows,
} from "../behaviors/text-editing.ts"
import type { Rect } from "../cells/cells.ts"
import { definePrimitive, type PrimitiveContext } from "../primitive/primitive.ts"
import type { Key } from "../terminal/keys.ts"
import { widthOf } from "../text/text.ts"
import type { InputProps } from "./input.ts"
import { fieldApi, fieldState, takesFieldKeys } from "./text-field.ts"
import {
  highlightSelection,
  moveCursor,
  prepareSelection,
  startSelection,
} from "./text-selection.ts"

/** @experimental */
interface TextareaProps extends InputProps {
  /** The text, controlled. Lines are separated by `\n`. */
  value?: string
  /** Drawn dimmed while the textarea is empty. */
  placeholder?: string
  /**
   * Enter, typed on its own; `key` is null when an agent or the program submits. Without it,
   * Enter starts a new line.
   */
  onSubmit?: (value: string, key: Key | null) => void
  /**
   * Which keys submit: `"enter"`, with Shift+Enter for a new line, or `"mod+enter"`, with Enter
   * for a new line. `"enter"` unless set.
   */
  submitShortcut?: "enter" | "mod+enter"
}

/** The rows a value last laid out to, for a width, so one frame shares one layout. */
interface LayoutCache {
  value: string
  columns: number
  ambiguousWidth: number
  rows: TextRow[]
  /** Whether a value has been laid out: until then no pair of value and width matches. */
  valid: boolean
}

/** The rows `value` wraps to at `columns`, from the cache when it last laid out there. */
function cachedLayout(
  cache: LayoutCache,
  value: string,
  columns: number,
  ambiguousWidth = cache.ambiguousWidth,
) {
  if (
    cache.valid &&
    cache.columns === columns &&
    cache.value === value &&
    cache.ambiguousWidth === ambiguousWidth
  ) {
    return cache.rows
  }
  const rows = wrapTextRows(value, columns, cache.rows, ambiguousWidth)
  cache.value = value
  cache.columns = columns
  cache.ambiguousWidth = ambiguousWidth
  cache.rows = rows
  cache.valid = true
  return rows
}

function createTextarea() {
  return definePrimitive({
    name: "textarea",
    raised: true,
    state: (context: PrimitiveContext<TextareaProps>) => ({
      ...fieldState(context),
      /** How wide the text was last drawn, for Up and Down. */
      columns: 80,
      /** The rows the value wrapped to last, for the width it wrapped at. */
      layout: { value: "", columns: 0, ambiguousWidth: 1, rows: [] as TextRow[], valid: false },
    }),
    api: (context, state) => {
      const editing = createMultilineEditing()
      return {
        ...fieldApi(
          context,
          state,
          (current, key) =>
            editing.edit(
              { ...current, goal: state.goal },
              state.columns,
              key,
              state.layout.ambiguousWidth,
            ),
          (key) =>
            key.name === "enter" &&
            !key.alt &&
            !key.shift &&
            key.ctrl === (context.props().submitShortcut === "mod+enter"),
        ),
        /** How many rows the text takes `columns` wide. */
        rows: (columns: number) => cachedLayout(state.layout, state.value.get(), columns).length,
      }
    },
    agent: (root) => ({
      state: { value: root.state.value.get(), placeholder: root.props.placeholder ?? "" },
      items: [],
      actions: {
        setValue: (args) => {
          root.api.setValue(args[0] ?? "")
          return ""
        },
        submit: () => (root.api.submit() ? "" : "it has no onSubmit"),
      },
    }),
    slots: (slot, Root) => {
      const Field = slot("field", {
        fill: true,
        focusable: (field) => takesFieldKeys(field.props),
        keys: (key, field) => field.api.edit(key) || (field.props.onKey?.(key) ?? false),
        mouse: (key, field) => {
          const mouse = key.mouse
          if (
            mouse?.action !== "press" ||
            mouse.button !== "left" ||
            !takesFieldKeys(field.props)
          ) {
            return false
          }
          const state = field.state
          const value = state.value.get()
          const at = (x: number, y: number, rect: Rect) => {
            const rows = cachedLayout(
              state.layout,
              value,
              Math.max(1, rect.columns),
              field.frame.cells.ambiguousWidth,
            )
            const row = rows[Math.max(0, Math.min(rows.length - 1, state.offset + y - rect.y))]
            return textIndexAt(value, row, x - rect.x, field.frame.cells.ambiguousWidth)
          }
          moveCursor(state, at(mouse.x, mouse.y, field.rect), key.shift)
          startSelection(state.selection, (x, y, rect) => moveCursor(state, at(x, y, rect), true))
          return true
        },
        draw: (field) => {
          const { x, y, columns } = field.rect
          const value = field.state.value.get()
          prepareSelection(
            field,
            value,
            field.props.error ? field.theme.destructive : field.props.style,
          )
          const cursor = Math.max(0, Math.min(value.length, field.state.cursor))
          field.state.cursor = cursor
          field.state.columns = Math.max(1, columns)
          const placeholder = field.props.placeholder ?? ""
          if (!value && placeholder) {
            const muted = field.props.disabled === true ? field.theme.disabled : field.theme.muted
            text(
              field.frame,
              x,
              y,
              placeholder,
              field.props.style ? instanceStyle(muted, field.props.style) : muted,
              field.rect,
            )
          }
          const rows = cachedLayout(
            field.state.layout,
            value,
            columns,
            field.frame.cells.ambiguousWidth,
          )
          const at = textRowOf(rows, cursor)
          const offset = scrollIntoView(field.state.offset, at, field.rect.rows, rows.length)
          field.state.offset = offset
          const theme = field.theme
          const style =
            field.props.disabled === true
              ? instanceStyle(theme.disabled, field.props.style ?? {})
              : field.props.error
                ? theme.destructive
                : field.style
          for (let row = 0; row < field.rect.rows && offset + row < rows.length; row++) {
            const { start, end } = rows[offset + row]
            text(field.frame, x, y + row, value.slice(start, end), style, field.rect)
            highlightSelection(field.state.selection, y + row, start, end)
          }
          if (field.focused && at >= offset && at < offset + field.rect.rows) {
            const column = Math.min(
              Math.max(0, columns - 1),
              widthOf(value.slice(rows[at].start, cursor), field.frame.cells.ambiguousWidth),
            )
            field.frame.cursor = { x: x + column, y: y + at - offset }
          }
        },
      })
      const Message = slot("message", {
        draw: (message) => {
          const { x, y } = message.rect
          const theme = message.frame.theme
          if (message.props.error) {
            text(message.frame, x, y, message.props.error, theme.destructive, message.rect)
          } else if (message.props.description) {
            text(message.frame, x, y, message.props.description, theme.muted, message.rect)
          }
        },
      })
      return { Root, Field, Message }
    },
  })
}

type TextareaComponent = ReturnType<typeof createTextarea>

let textareaInstance: TextareaComponent | undefined

function textareaComponent(): TextareaComponent {
  return (textareaInstance ??= createTextarea())
}

/**
 * Text of several lines to type into. Each line edits the way a shell does, Shift+Enter,
 * Alt+Enter or Ctrl+J start a new line, a paste keeps its lines, and Up and Down move between the
 * rows as they're wrapped. Up on the first row and Down on the last are left to the app, for
 * history. It scrolls to keep the cursor in view; `api.rows(columns)` says how many rows the text
 * takes, for a textarea that grows with it.
 * @experimental
 */
const Textarea: TextareaComponent = {
  Root(...args: Parameters<TextareaComponent["Root"]>) {
    return textareaComponent().Root(...args)
  },
  Field(...args: Parameters<TextareaComponent["Field"]>) {
    return textareaComponent().Field(...args)
  },
  Message(...args: Parameters<TextareaComponent["Message"]>) {
    return textareaComponent().Message(...args)
  },
}

export { Textarea, type TextareaProps }
