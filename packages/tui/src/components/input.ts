import { scrollIntoView } from "../behaviors/scroll.ts"
import { editText, indexAtColumn } from "../behaviors/text-editing.ts"
import type { ChangeDetails, PrimitiveContext, RootProps } from "../primitive/primitive.ts"
import type { Key } from "../terminal/keys.ts"
import { clusterAt, clusterEnd, clusterWidth, widthOf } from "../text/text.ts"
import { defineTextField, fieldApi, fieldState } from "./text-field.ts"
import { drawTextRow } from "./text-selection.ts"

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
  return defineTextField({
    name: "input",
    state: (context: PrimitiveContext<InputProps>) => fieldState(context),
    api: (context, state) =>
      fieldApi(
        context,
        state,
        editText,
        (key) => key.name === "enter" && !key.ctrl && !key.alt && !key.shift,
      ),
    indexAt: ({ state, frame }, column) =>
      indexAtColumn(state.value.get(), state.offset + column, frame.cells.ambiguousWidth),
    draw: (field, value, style) => {
      const { frame, state, rect } = field
      const { x, y, columns } = rect
      const ambiguous = frame.cells.ambiguousWidth
      const column = widthOf(value.slice(0, state.cursor), ambiguous)
      // One column past the text is where the cursor sits at its end.
      const scrolled = scrollIntoView(state.offset, column, columns, widthOf(value, ambiguous) + 1)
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
      while (at < value.length) {
        const packed = clusterAt(value, at, ambiguous)
        const width = clusterWidth(packed)
        if (shown + width > end) {
          break
        }
        shown += width
        at = clusterEnd(packed)
      }
      state.offset = offset
      drawTextRow(field, y, value.slice(from, at), style, from)
      if (field.focused) {
        frame.cursor = { x: x + column - offset, y }
      }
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
