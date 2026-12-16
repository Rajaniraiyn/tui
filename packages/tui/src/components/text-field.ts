import {
  textBoundary,
  type TextEditReason,
  type TextEditingState,
} from "../behaviors/text-editing.ts"
import { controllable, type PrimitiveContext } from "../primitive/primitive.ts"
import type { Key } from "../terminal/keys.ts"
import type { InputProps } from "./input.ts"
import {
  hasSelection,
  moveCursor,
  selectedText,
  selectionKey,
  textCursor,
} from "./text-selection.ts"

function fieldState<Props extends InputProps>(context: PrimitiveContext<Props>) {
  const value = controllable(
    context,
    "value",
    (props) => props.value,
    context.props().defaultValue ?? "",
    (props, next, details) => props.onValueChange?.(next, details),
  )
  return { value, ...textCursor(value.get()), offset: 0 }
}

function takesFieldKeys(props: InputProps) {
  return !props.disabled && (!props.readOnly || props.selectable === true)
}

function limitedText(value: string, max: number | undefined) {
  return max === undefined || value.length <= max ? value : value.slice(0, textBoundary(value, max))
}

interface FieldEdit {
  value: string
  cursor: number
  reason: TextEditReason
  goal?: number
}

function fieldApi<
  Props extends InputProps,
  State extends ReturnType<typeof fieldState>,
  Edit extends FieldEdit,
>(
  context: PrimitiveContext<Props>,
  state: State,
  apply: (state: TextEditingState, key: Key) => Edit | null,
  submits: (key: Key) => boolean,
) {
  function locked() {
    const props = context.props()
    return props.disabled === true || props.readOnly === true
  }

  function afterChange(value: string, cursor: number) {
    if (state.selection) {
      state.selection.source = value
    }
    moveCursor(state, textBoundary(value, cursor), false)
  }

  function edit(key: Key) {
    const props = context.props()
    if (!takesFieldKeys(props)) {
      return false
    }
    if (props.selectable && selectionKey(state.selection, key)) {
      context.redraw()
      return true
    }
    const value = state.value.get()
    if (props.onSubmit && !props.readOnly && key.alone && submits(key)) {
      props.onSubmit(value, key)
      return true
    }
    const cursor = Math.max(0, Math.min(value.length, state.cursor))
    const range = state.selection
    const anchor = range && hasSelection(range) && props.selectable ? range.anchor : cursor
    const next = apply({ value, cursor, anchor: props.selectable ? anchor : undefined }, key)
    if (!next) {
      return false
    }
    if (next.reason === "cursor") {
      moveCursor(state, next.cursor, key.shift && props.selectable === true, 0, next.goal)
      context.redraw()
      return true
    }
    if (props.readOnly) {
      return false
    }
    const max = props.maxLength
    const kept = value.length - Math.abs(cursor - anchor)
    const added = next.value.length - kept
    if (max !== undefined && next.value.length > max && added > 0) {
      const start = next.cursor - added
      const insert = limitedText(next.value.slice(start, next.cursor), max - kept)
      if (!insert) {
        return true
      }
      next.value = next.value.slice(0, start) + insert + next.value.slice(next.cursor)
      next.cursor = start + insert.length
    }
    if (next.value === value || state.value.set(next.value, next.reason, key)) {
      afterChange(next.value, next.cursor)
      context.redraw()
    }
    return true
  }

  return {
    /** Replaces the text and puts the cursor at its end. */
    setValue: (value: string) => {
      if (locked()) {
        return
      }
      const next = limitedText(value, context.props().maxLength)
      if (state.value.set(next, "imperative", null)) {
        afterChange(next, next.length)
      }
    },
    /** Empties the text. False when it was already empty or the change was canceled. */
    clear: () => {
      if (locked() || state.value.get() === "") {
        return false
      }
      if (state.value.set("", "clear-press", null)) {
        afterChange("", 0)
        return true
      }
      return false
    },
    /** Calls `onSubmit` with the text, as Enter does. False when there's no `onSubmit`. */
    submit: () => {
      const submit = context.props().onSubmit
      if (!submit) {
        return false
      }
      submit(state.value.get(), null)
      return true
    },
    /** Whether there's text to copy, without reading it. */
    hasSelection: () => hasSelection(state.selection),
    /** The selected text, or an empty string when there's no selection. */
    selectedText: () => selectedText(state.selection),
    /** What a key does to the text, as `Field` does with it. True when it did something. */
    edit,
  }
}

export { fieldApi, fieldState, limitedText, takesFieldKeys }
