import { text } from "../app/frame.ts"
import { instanceStyle } from "../app/theme.ts"
import {
  textBoundary,
  type TextEditReason,
  type TextEditingState,
} from "../behaviors/text-editing.ts"
import type { Rect } from "../cells/cells.ts"
import type { StyleInput } from "../cells/style.ts"
import {
  controllable,
  definePrimitive,
  type Part,
  type PrimitiveContext,
} from "../primitive/primitive.ts"
import type { Key } from "../terminal/keys.ts"
import type { InputProps } from "./input.ts"
import {
  activeSelection,
  moveCursor,
  prepareSelection,
  selectedText,
  selectionKey,
  startSelection,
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
    if (props.selectable && selectionKey(state, key)) {
      context.redraw()
      return true
    }
    const value = state.value.get()
    if (props.onSubmit && !props.readOnly && key.alone && submits(key)) {
      props.onSubmit(value, key)
      return true
    }
    const cursor = Math.max(0, Math.min(value.length, state.cursor))
    const anchor = props.selectable ? (activeSelection(state)?.anchor.cursor ?? cursor) : cursor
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
    hasSelection: () => activeSelection(state) !== null,
    /** The selected text, or an empty string when there's no selection. */
    selectedText: () => selectedText(state),
    /** What a key does to the text, as `Field` does with it. True when it did something. */
    edit,
  }
}

function defineTextField<
  Props extends InputProps,
  State extends ReturnType<typeof fieldState>,
  Api extends ReturnType<typeof fieldApi>,
>(definition: {
  name: string
  state: (context: PrimitiveContext<Props>) => State
  api: (context: PrimitiveContext<Props>, state: State) => Api
  indexAt: (field: Part<State, Api, Props>, column: number, row: number, extend: boolean) => number
  draw: (field: Part<State, Api, Props>, value: string, style: number | StyleInput) => void
}) {
  return definePrimitive({
    name: definition.name,
    raised: true,
    state: definition.state,
    api: definition.api,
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
          const { state } = field
          const place = (x: number, y: number, rect: Rect, extend: boolean) => {
            const at = definition.indexAt(field, x - rect.x, y - rect.y, extend)
            moveCursor(state, at, extend)
          }
          place(mouse.x, mouse.y, field.rect, key.shift && state.selection !== null)
          startSelection(state.selection, (x, y, rect) => place(x, y, rect, true))
          return true
        },
        draw: (field) => {
          const { frame, state, rect, props, theme } = field
          const value = state.value.get()
          const error = props.error ? theme.destructive : undefined
          prepareSelection(field, value, error ?? props.style)
          state.cursor = Math.max(0, Math.min(value.length, state.cursor))
          if (!value && props.placeholder) {
            const muted = props.disabled ? theme.disabled : theme.muted
            const style = props.style ? instanceStyle(muted, props.style) : muted
            text(frame, rect.x, rect.y, props.placeholder, style, rect)
          }
          const style = props.disabled
            ? instanceStyle(theme.disabled, props.style ?? {})
            : (error ?? field.style)
          definition.draw(field, value, style)
        },
      })
      const Message = slot("message", {
        draw: ({ frame, props, rect }) => {
          if (props.error) {
            text(frame, rect.x, rect.y, props.error, frame.theme.destructive, rect)
          } else if (props.description) {
            text(frame, rect.x, rect.y, props.description, frame.theme.muted, rect)
          }
        },
      })
      return { Root, Field, Message }
    },
  })
}

export { defineTextField, fieldApi, fieldState, limitedText, takesFieldKeys }
