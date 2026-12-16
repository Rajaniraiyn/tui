import { text } from "../app/frame.ts"
import { instanceStyle } from "../app/theme.ts"
import { scrollIntoView } from "../behaviors/scroll.ts"
import { createTextEditing, indexAtColumn } from "../behaviors/text-editing.ts"
import {
  type ChangeDetails,
  definePrimitive,
  type PrimitiveContext,
  type RootProps,
} from "../primitive/primitive.ts"
import type { Key } from "../terminal/keys.ts"
import { clusterAt, clusterEnd, clusterWidth, widthOf } from "../text/text.ts"
import { fieldApi, fieldState, takesFieldKeys } from "./text-field.ts"
import {
  highlightSelection,
  moveCursor,
  prepareSelection,
  startSelection,
} from "./text-selection.ts"

/** @experimental */
interface InputProps extends RootProps {
  /** The text, controlled. */
  value?: string
  defaultValue?: string
  /** Reasons: `input-change`, `clear-press` or `imperative`. */
  onValueChange?: (value: string, details: ChangeDetails) => void
  /** Drawn dimmed while the input is empty. */
  placeholder?: string
  /** Enter, typed on its own; `key` is null when an agent or the program submits. */
  onSubmit?: (value: string, key: Key | null) => void
  /** Whether it takes no keys and Tab skips it. Its text is drawn dimmed. */
  disabled?: boolean
  /** Prevents edits. Tab skips it unless `selectable` is true. */
  readOnly?: boolean
  /** Lets the user select with Shift or a drag and copy with Ctrl+C. Off by default. */
  selectable?: boolean
  /** Why it's invalid, drawn by `Message`. The text is drawn in the theme's `destructive` style. */
  error?: string
  /** Drawn by `Message` under the field while it has no error. */
  description?: string
  /** Whether an empty value is invalid in a `Form`. */
  required?: boolean
  /** The most characters it takes. Later ones are dropped. */
  maxLength?: number
  /** Keys it doesn't take itself, after editing. True when it took one. */
  onKey?: (key: Key) => boolean
}

function createInput() {
  return definePrimitive({
    name: "input",
    raised: true,
    state: (context: PrimitiveContext<InputProps>) => fieldState(context),
    api: (context, state) => {
      const editing = createTextEditing()
      return fieldApi(
        context,
        state,
        (current, key) => editing.edit(current, key),
        (key) => key.name === "enter" && !key.ctrl && !key.alt && !key.shift,
      )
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
          const at = (column: number) =>
            indexAtColumn(value, state.offset + column, field.frame.cells.ambiguousWidth)
          moveCursor(state, at(mouse.x - field.rect.x), key.shift)
          startSelection(state.selection, (x, _y, rect) => moveCursor(state, at(x - rect.x), true))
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
          const ambiguous = field.frame.cells.ambiguousWidth
          const column = widthOf(value.slice(0, cursor), ambiguous)
          // One column past the text is where the cursor sits at its end.
          const scrolled = scrollIntoView(
            field.state.offset,
            column,
            columns,
            widthOf(value, ambiguous) + 1,
          )
          // A wide character can't be cut in half: the view starts where the next character
          // starts, so the text, the cursor and the mouse count columns from the same place.
          // The first walk finds that place; the second draws from it.
          let at = 0
          let shown = 0
          while (at < value.length && shown < scrolled) {
            const packed = clusterAt(value, at, ambiguous)
            shown += clusterWidth(packed)
            at = clusterEnd(packed)
          }
          const from = at
          const offset = Math.min(column, shown)
          const end = offset + columns
          let to = value.length
          while (at < value.length) {
            const packed = clusterAt(value, at, ambiguous)
            const width = clusterWidth(packed)
            if (shown + width > end) {
              to = at
              break
            }
            shown += width
            at = clusterEnd(packed)
          }
          field.state.offset = offset
          const theme = field.theme
          const style =
            field.props.disabled === true
              ? instanceStyle(theme.disabled, field.props.style ?? {})
              : field.props.error
                ? theme.destructive
                : field.style
          text(field.frame, x, y, value.slice(from, to), style, field.rect)
          highlightSelection(field.state.selection, y, from, to)
          if (field.focused) {
            field.frame.cursor = { x: x + column - offset, y }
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

type InputComponent = ReturnType<typeof createInput>

let inputInstance: InputComponent | undefined

function inputComponent(): InputComponent {
  return (inputInstance ??= createInput())
}

/**
 * One line of text to type into. It edits the way a shell does, takes a paste whole, and scrolls
 * sideways to keep the cursor in view.
 * @experimental
 */
const Input: InputComponent = {
  Root(...args: Parameters<InputComponent["Root"]>) {
    return inputComponent().Root(...args)
  },
  Field(...args: Parameters<InputComponent["Field"]>) {
    return inputComponent().Field(...args)
  },
  Message(...args: Parameters<InputComponent["Message"]>) {
    return inputComponent().Message(...args)
  },
}

export { Input, type InputProps }
