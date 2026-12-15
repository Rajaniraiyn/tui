import type { Controllable } from "../primitive/primitive.ts"
import type { Key } from "../terminal/keys.ts"
import {
  createNavigationState,
  navigationMove,
  type NavigationOrientation,
  type NavigationState,
} from "./list-navigation.ts"
import {
  anchoredOffset,
  type ScrollAnchor,
  scrollIntoView,
  wheelKey,
  wheelOffset,
  wheelSteps,
} from "./scroll.ts"
import type { Selection, SelectionMode, SelectionOptions } from "./selection.ts"
import { typeaheadFind, type TypeaheadState } from "./typeahead.ts"

const NO_VALUES: readonly string[] = []

/** How many rows a source draws; the values' count when it does not say. */
function rowsOf(source: ListSource) {
  return source.rowCount === undefined ? source.values().length : source.rowCount()
}

/**
 * The rows a list moves through, read through six calls: a collection's rows, a tree's visible
 * rows, or a table's. `createCollection` returns one, and so does a component that flattens its
 * own rows.
 * @experimental
 */
interface ListSource {
  /**
   * How many drawable rows there are, group headings and separators included. The values' count
   * unless set, which is every row when the source draws no headings.
   */
  rowCount?: () => number
  /** The selectable values, in drawing order. */
  values: () => readonly string[]
  /** Whether a value is a row the keys can stop on. */
  has: (value: string) => boolean
  /** Whether the keys and the pointer skip a value. */
  isDisabled: (value: string) => boolean
  /** A value's label, which typeahead matches. */
  labelOf: (value: string) => string
  /** A value's visual row, for scrolling it into view, or -1. */
  rowIndexOf: (value: string) => number
  /**
   * Where a value the keys are on lands among the rows, such as the branch row of a folded node.
   * The value itself unless set.
   */
  resolve?: (value: string) => string
}

/** What a list's keys do beyond moving. @experimental */
interface ListKeyHooks {
  /** Whether the list takes keys. False unless set. */
  disabled?: () => boolean
  /**
   * A key to run before navigation, such as a tree's Left and Right on its branches. True when it
   * took the key.
   */
  onKey?: (key: Key, current: string) => boolean
  /** Enter to run before a pick, such as a submit. True when it took the key. */
  onEnter?: (current: string, key: Key) => boolean
  /** What Enter or Space does. True when it took the pick. */
  onPick?: (value: string, key: Key) => boolean
  /** Called when a key moved the highlight, so the caller stores the row it moved to. */
  onMove?: (value: string, key: Key) => void
}

/**
 * What a key does in a list-like: the arrows, Home and End, the page keys, typed letters, and
 * Enter or Space. It reads the rows through `source`, reports the row it moved to, and changes
 * nothing itself. True when it took the key.
 * @experimental
 */
function listKeys(
  navigation: NavigationState,
  typeahead: TypeaheadState | null,
  source: ListSource,
  current: string,
  key: Key,
  spaceSelects: boolean,
  spaceCtrl: boolean,
  hooks: ListKeyHooks | null,
) {
  if (hooks !== null && hooks.disabled !== undefined && hooks.disabled() === true) {
    return false
  }
  if (hooks !== null && hooks.onKey !== undefined && hooks.onKey(key, current) === true) {
    return true
  }
  const values = source.values()
  const moved = navigationMove(navigation, values, current, key, source.isDisabled)
  if (moved !== null) {
    if (hooks !== null && hooks.onMove !== undefined) {
      hooks.onMove(moved, key)
    }
    return true
  }
  if (typeahead !== null) {
    const found = typeaheadFind(typeahead, values, source.labelOf, current, key, source.isDisabled)
    if (found !== null) {
      if (hooks !== null && hooks.onMove !== undefined) {
        hooks.onMove(found, key)
      }
      return true
    }
  }
  const space =
    spaceSelects && key.name === "char" && key.text === " " && !key.alt && (!key.ctrl || spaceCtrl)
  const picks = key.name === "enter" || space
  if (!picks || !key.alone || !current) {
    return false
  }
  if (key.name === "enter" && hooks !== null && hooks.onEnter !== undefined) {
    if (hooks.onEnter(current, key) === true) {
      return true
    }
  }
  return hooks !== null && hooks.onPick !== undefined && hooks.onPick(current, key)
}

/**
 * The row the keys are on: the highlighted row, resolved to a row that is drawn, or empty when
 * there is none. @experimental
 */
function listResolved(source: ListSource, highlighted: Controllable<string>) {
  const at = highlighted.get()
  if (!at) {
    return ""
  }
  const resolved = source.resolve === undefined ? at : source.resolve(at)
  return resolved && source.has(resolved) && !source.isDisabled(resolved) ? resolved : ""
}

/**
 * The row a list's keys are on: the highlighted row, the selected one, or the first enabled row.
 * @experimental
 */
function listCurrent(
  source: ListSource,
  highlighted: Controllable<string>,
  selected: (() => readonly string[]) | null = null,
) {
  const at = listResolved(source, highlighted)
  if (at) {
    return at
  }
  if (selected !== null) {
    const chosen = selected()
    for (let index = 0; index < chosen.length; index++) {
      const value = chosen[index]
      if (source.has(value) && !source.isDisabled(value)) {
        return value
      }
    }
  }
  const values = source.values()
  for (let index = 0; index < values.length; index++) {
    const value = values[index]
    if (!source.isDisabled(value)) {
      return value
    }
  }
  return ""
}

/** Moves the highlight to an enabled row. True when it moved. @experimental */
function listHighlight(
  source: ListSource,
  highlighted: Controllable<string>,
  value: string,
  key: Key | null = null,
) {
  if (!source.has(value) || source.isDisabled(value)) {
    return false
  }
  return highlighted.set(value, key ? "item-press" : "imperative", key)
}

/** The first row in view and what the last settle read, for `listSettle`. @experimental */
interface ListViewState {
  /** The first row in view. */
  offset: number
  /** The row count when the first row was last derived. */
  shownTotal: number
  /** The height settled last: a resize scrolls back to the highlight. */
  shownRows: number
  /** The highlighted row's row at the last settle: the view scrolls to it when that changes. */
  shownIndex: number
  /** Whether the next settle scrolls the highlight into view, even when it didn't move. */
  reveal: boolean
}

/** An empty view, at the first row. @experimental */
function createListViewState() {
  return { offset: 0, shownTotal: -1, shownRows: -1, shownIndex: -1, reveal: false }
}

/**
 * Settles the view for `viewportRows` and returns the first row in view. It keeps the row the
 * anchor names as the rows change, and follows `current` when the highlight moves rather than
 * when the wheel moved the view away from it.
 * @experimental
 */
function listSettle(
  state: ListViewState,
  source: ListSource,
  current: string,
  anchor: ScrollAnchor,
  viewportRows: number,
) {
  const rows = Math.max(0, Math.floor(viewportRows))
  const total = rowsOf(source)
  const index = source.rowIndexOf(current)
  let next = anchoredOffset(state.offset, state.shownTotal, total, rows, anchor)
  next = Math.min(next, Math.max(0, total - rows))
  if (state.reveal || index !== state.shownIndex || rows !== state.shownRows) {
    if (index >= 0) {
      next = scrollIntoView(next, index, rows, total)
    }
    state.reveal = false
    state.shownIndex = index
    state.shownRows = rows
  }
  state.offset = next
  state.shownTotal = total
  return state.offset
}

/**
 * What a wheel report does: `fallbackStep` rows, or the arrow key it becomes with
 * `wheelAsArrows`. Returns false at a boundary, so the wheel can bubble to an outer view.
 * @experimental
 */
function listWheel(
  state: ListViewState,
  source: ListSource,
  key: Key,
  viewportRows: number,
  fallbackStep: number,
  wheelAsArrows: boolean,
  keys: ((key: Key) => boolean) | null,
) {
  if (wheelAsArrows) {
    const arrow = wheelKey(key)
    return arrow === null || keys === null ? false : keys(arrow)
  }
  const ticks = wheelSteps(key)
  if (ticks === 0 || viewportRows === 0) {
    return false
  }
  const next = wheelOffset(state.offset, ticks, viewportRows, rowsOf(source), fallbackStep)
  if (next === state.offset) {
    return false
  }
  state.offset = next
  return true
}

/** @experimental */
interface ListBehaviorOptions {
  /** The rows it moves through. */
  source: ListSource
  /** The highlighted value, controlled or held by the caller. */
  highlighted: Controllable<string>
  /** The selected values now, in draw order. None unless set. */
  selected?: () => readonly string[]
  /** Whether a value is selected, without building the list. */
  hasSelected?: (value: string) => boolean
  /** Stores the selected values. True when it changed. Nothing selects unless set. */
  setSelected?: (values: readonly string[], reason: string, key: Key | null) => boolean
  /** `"single"` unless set. */
  selectionMode?: () => SelectionMode
  /** Whether the selection follows the keys. `"manual"` unless set. */
  activation?: () => "automatic" | "manual"
  /** Which arrows move. `"vertical"` unless set. */
  orientation?: () => NavigationOrientation
  /** Whether moving past an end goes around. False unless set. */
  loop?: () => boolean
  /**
   * Builds the selection, such as `createSelection`. It receives the options this list reads
   * from: the source's values, the selected values, its setters, the current value, and
   * which values are selectable. Nothing selects when unset.
   */
  selection?: (options: SelectionOptions) => Selection
  /**
   * Builds the typeahead's memory, such as `createTypeaheadState`, or returns null for a list that
   * leaves typed letters to the app. Typed letters move the highlight when it has one.
   */
  typeahead?: () => TypeaheadState | null
  /** Whether Space picks the highlighted item. True unless set. */
  spaceSelects?: () => boolean
  /** Whether Ctrl+A selects every enabled item in multiple mode. True unless set. */
  selectAll?: () => boolean
  /** Whether the list takes keys and clicks. False unless set. */
  disabled?: () => boolean
  /** What the view keeps in place as rows change. `"top"` unless set. */
  anchor?: () => ScrollAnchor
  /** Whether the wheel moves the highlight instead of the view. False unless set. */
  wheelAsArrows?: () => boolean
  /** An item press to run before selection, such as a component's `press`. True when it took it. */
  onItemPress?: (value: string, key: Key | null) => boolean
  /** Enter to run before selection, such as a submit. True when it took the key. */
  onEnter?: (current: string, key: Key) => boolean
  /**
   * A key to run before navigation, such as a tree's Left and Right on its branches. True when it
   * took the key.
   */
  onKey?: (key: Key, current: string) => boolean
  /** What a plain click does in multiple mode. `"replace"` unless set. */
  multipleClick?: () => "replace" | "toggle"
}

/**
 * The list engine shared by list-like components: a row source, a highlight, navigation and
 * scrolling, and the selection and typeahead it composes when the caller gives them. It reads
 * keys and pointer reports, changes the caller's state, and draws nothing. A component that needs
 * less composes `listCurrent`, `listKeys`, `listSettle`, and `listWheel` itself.
 * @experimental
 */
function createList(options: ListBehaviorOptions) {
  const { source } = options
  const highlighted = options.highlighted
  const navigation = createNavigationState({
    loop: options.loop ?? (() => false),
    orientation: () => options.orientation?.() ?? "vertical",
  })
  const typeahead = options.typeahead === undefined ? null : options.typeahead()
  const view = createListViewState()
  function selectedValues() {
    return options.selected === undefined ? NO_VALUES : options.selected()
  }
  function setSelected(values: readonly string[], reason: string, key: Key | null) {
    return options.setSelected === undefined ? false : options.setSelected(values, reason, key)
  }
  function mode() {
    return options.selectionMode?.() ?? "single"
  }
  function automatic() {
    return (options.activation?.() ?? "manual") === "automatic"
  }
  function disabled() {
    return options.disabled?.() === true
  }
  function current() {
    return listCurrent(source, highlighted, options.selected ?? null)
  }
  const selection =
    options.selection?.({
      mode,
      values: () => source.values(),
      selected: selectedValues,
      has: options.hasSelected,
      set: setSelected,
      current,
      selectable: (value) => !source.isDisabled(value),
    }) ?? null
  /** Whether the key is Ctrl+A on a multiple selection that takes it. */
  function selectsAll(key: Key) {
    return (
      key.ctrl &&
      !key.alt &&
      !key.shift &&
      key.name === "char" &&
      key.text.toLowerCase() === "a" &&
      mode() === "multiple" &&
      options.selectAll?.() !== false
    )
  }
  function select(value: string, key: Key | null = null) {
    if (selection === null || disabled() || source.isDisabled(value)) {
      return false
    }
    highlighted.set(value, "item-press", key)
    return selection.selectOnly(value, key)
  }
  function toggle(value: string, key: Key | null = null) {
    if (selection === null || disabled() || source.isDisabled(value)) {
      return false
    }
    highlighted.set(value, "item-press", key)
    return selection.toggle(value, key)
  }
  function pick(value: string, key: Key | null = null) {
    if (selection === null || disabled() || source.isDisabled(value)) {
      return false
    }
    if (mode() === "multiple" && key?.shift) {
      selection.extendTo(value, key)
      highlighted.set(value, "item-press", key)
      return true
    }
    highlighted.set(value, "item-press", key)
    if (mode() === "multiple" && key?.ctrl) {
      return selection.toggle(value, key)
    }
    if (mode() === "multiple" && (options.multipleClick?.() ?? "replace") === "toggle") {
      return selection.toggle(value, key)
    }
    return selection.selectOnly(value, key)
  }
  const hooks: ListKeyHooks = {
    disabled: options.disabled,
    onKey: (key, at) => {
      if (selection !== null && selectsAll(key)) {
        return selection.toggleAll(key)
      }
      return options.onKey?.(key, at) === true
    },
    onEnter: options.onEnter,
    onPick: (value, key) => {
      if (options.onItemPress?.(value, key) === true) {
        return true
      }
      if (selection === null) {
        return false
      }
      if (mode() === "multiple") {
        toggle(value, key)
      } else {
        select(value, key)
      }
      return true
    },
    onMove: (value, key) => {
      if (selection !== null && key.shift && mode() === "multiple") {
        selection.extendTo(value, key)
      }
      const moved = highlighted.set(value, "list-navigation", key)
      if (selection !== null && moved && automatic() && mode() === "single") {
        setSelected([value], "list-navigation", key)
      }
      view.reveal = true
    },
  }
  /** What a key does. True when it took it. */
  function keys(key: Key) {
    return listKeys(
      navigation,
      typeahead,
      source,
      current(),
      key,
      options.spaceSelects?.() !== false,
      mode() === "multiple",
      hooks,
    )
  }
  function highlight(value: string, key: Key | null = null) {
    return disabled() ? false : listHighlight(source, highlighted, value, key)
  }
  function settle(viewportRows: number) {
    return listSettle(view, source, current(), options.anchor?.() ?? "top", viewportRows)
  }
  function wheel(key: Key, viewportRows: number, fallbackStep: number) {
    if (disabled()) {
      return false
    }
    return listWheel(
      view,
      source,
      key,
      viewportRows,
      fallbackStep,
      options.wheelAsArrows?.() === true,
      keys,
    )
  }
  return {
    source,
    selection,
    /** The first row in view. */
    offset: () => view.offset,
    /** Scrolls the highlight into view at the next settle. */
    reveal: () => {
      view.reveal = true
    },
    current,
    highlight,
    select,
    toggle,
    pick,
    keys,
    wheel,
    settle,
  }
}

export {
  createList,
  createListViewState,
  listCurrent,
  listHighlight,
  listKeys,
  listResolved,
  listSettle,
  listWheel,
  type ListBehaviorOptions,
  type ListKeyHooks,
  type ListSource,
  type ListViewState,
}
