import type { Frame } from "../app/frame.ts"
import { text } from "../app/frame.ts"
import type { Rect } from "../cells/cells.ts"
import type { StyleInput } from "../cells/style.ts"
import { type Key } from "../terminal/keys.ts"
import { truncate } from "../text/text.ts"
import { caseIgnorableRanges, casedRanges, lowerRuns } from "./lowercase-runs.ts"

/**
 * One action and the keys that run it. A binding without a scope applies everywhere; one with
 * a scope applies only while that scope is active.
 * @experimental
 */
interface KeyBinding {
  /** One shortcut like `"ctrl+k"`, or several for the same action. */
  keys: string | readonly string[]
  /** What the key does. `handle` returns it. */
  action: string
  /** What `help` and `drawHelp` show. A binding without one is left out of `help`. */
  description?: string
  /** Whether the binding applies now. False lets the key fall through to the next binding. */
  when?: () => boolean
  /** The scope it applies in, such as `"editor"` or a widget's id. Omitted for every scope. */
  scope?: string
}

/** @experimental */
interface KeymapOptions {
  /** The bindings, in declaration order. */
  bindings: readonly KeyBinding[]
  /** Scopes that start disabled. Their bindings are skipped until `setScopeEnabled` turns them on. */
  disabledScopes?: readonly string[]
}

/**
 * An active binding, as `help` reports it: its action, every key that runs it, and its
 * description.
 * @experimental
 */
interface KeyHelpEntry {
  action: string
  keys: readonly string[]
  description: string
  /** The binding's scope, when it has one. */
  scope?: string
}

/**
 * What a key does in the active scopes. Pass scopes innermost first: a binding in the first
 * scope wins over one in a later scope, and global bindings come after every scope.
 * @experimental
 */
interface Keymap {
  /** The action a key runs, or null. */
  handle: (key: Key, scope?: string | readonly string[]) => string | null
  /** The active bindings with descriptions, in declaration order. */
  help: (scope?: string | readonly string[]) => readonly KeyHelpEntry[]
  /** Turns a scope on or off. A disabled scope's bindings are skipped. */
  setScopeEnabled: (scope: string, enabled: boolean) => void
  /** Whether a scope is enabled. */
  isScopeEnabled: (scope: string) => boolean
}

/** @experimental */
interface DrawHelpOptions {
  /** What's drawn between two hints. `" · "` unless set. */
  separator?: string
  /** What the line is drawn in. `frame.theme.muted` unless set. */
  style?: StyleInput
  /** What's drawn when there are no entries. Nothing unless set. */
  empty?: string
}

function scopesOf(scope?: string | readonly string[]) {
  if (scope === undefined) {
    return []
  }
  return typeof scope === "string" ? [scope] : scope
}

function keysOf(binding: KeyBinding) {
  return typeof binding.keys === "string" ? [binding.keys] : binding.keys
}

function compileShortcut(shortcut: string) {
  const parts = shortcut.toLowerCase().split("+")
  return {
    ctrl: parts.includes("ctrl"),
    alt: parts.includes("alt"),
    shift: parts.includes("shift"),
    target: parts[parts.length - 1],
  }
}

type CompiledShortcut = ReturnType<typeof compileShortcut>

/** Returns the lowercase code point of `cp` from inclusive [start, end, step, delta] runs. */
function lowerCodePoint(cp: number) {
  let low = 0
  let high = lowerRuns.length / 4 - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    const at = mid * 4
    if (cp < lowerRuns[at]) {
      high = mid - 1
    } else if (cp > lowerRuns[at + 1]) {
      low = mid + 1
    } else {
      return (cp - lowerRuns[at]) % lowerRuns[at + 2] === 0 ? cp + lowerRuns[at + 3] : cp
    }
  }
  return cp
}

function inRanges(ranges: Int32Array, cp: number) {
  let low = 0
  let high = ranges.length / 2 - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    const at = mid * 2
    if (cp < ranges[at]) {
      high = mid - 1
    } else if (cp > ranges[at + 1]) {
      low = mid + 1
    } else {
      return true
    }
  }
  return false
}

function codePointBefore(input: string, index: number) {
  const low = input.charCodeAt(index - 1)
  if (index > 1 && low >= 0xdc00 && low <= 0xdfff) {
    const high = input.charCodeAt(index - 2)
    if (high >= 0xd800 && high <= 0xdbff) {
      return input.codePointAt(index - 2)!
    }
  }
  return low
}

/** Whether the sigma at `index` lowercases to final sigma under the Unicode Final_Sigma rule. */
function isFinalSigma(input: string, index: number) {
  let i = index
  let before = false
  while (i > 0) {
    const cp = codePointBefore(input, i)
    i -= cp > 0xffff ? 2 : 1
    if (!inRanges(caseIgnorableRanges, cp)) {
      before = inRanges(casedRanges, cp)
      break
    }
  }
  if (!before) {
    return false
  }
  for (let j = index + 1; j < input.length;) {
    const cp = input.codePointAt(j)!
    j += cp > 0xffff ? 2 : 1
    if (!inRanges(caseIgnorableRanges, cp)) {
      return !inRanges(casedRanges, cp)
    }
  }
  return true
}

function foldCodePoint(input: string, index: number, cp: number) {
  if (cp === 0x3a3) {
    return isFinalSigma(input, index) ? 0x3c2 : 0x3c3
  }
  return cp < 128 ? (cp >= 65 && cp <= 90 ? cp + 32 : cp) : lowerCodePoint(cp)
}

function matchesText(typed: string, target: string) {
  if (typed === target) {
    return true
  }
  if (typed.length === 1 || (typed.length === 2 && typed.codePointAt(0)! > 0xffff)) {
    const cp = typed.codePointAt(0)!
    if (cp === 0x130) {
      return target === "i\u0307"
    }
    const lower = foldCodePoint(typed, 0, cp)
    return target.length === (lower > 0xffff ? 2 : 1) && target.codePointAt(0) === lower
  }
  let i = 0
  let j = 0
  while (i < typed.length) {
    const cp = typed.codePointAt(i)!
    const size = cp > 0xffff ? 2 : 1
    if (cp === 0x130) {
      if (target.codePointAt(j) !== 0x69 || target.codePointAt(j + 1) !== 0x307) {
        return false
      }
      j += 2
    } else {
      const lower = foldCodePoint(typed, i, cp)
      if (target.codePointAt(j) !== lower) {
        return false
      }
      j += lower > 0xffff ? 2 : 1
    }
    i += size
  }
  return j === target.length
}

function matchesCompiled(key: Key, shortcut: CompiledShortcut) {
  if (shortcut.ctrl !== key.ctrl || shortcut.alt !== key.alt || shortcut.shift !== key.shift) {
    return false
  }
  if (key.name === "char") {
    return key.text === " " ? shortcut.target === "space" : matchesText(key.text, shortcut.target)
  }
  return key.name === shortcut.target
}

function hasScope(scope: string | readonly string[], name: string) {
  return typeof scope === "string" ? scope === name : scope.indexOf(name) >= 0
}

/**
 * Collects key bindings into named actions. `handle` resolves a key against the active scopes:
 * the first scope with a matching binding wins, then global bindings, each in declaration order.
 * `help` lists the active bindings that have descriptions, and `drawHelp` draws them in one line.
 *
 * ```ts
 * const keymap = createKeymap([
 *   { keys: ["ctrl+k", "f1"], action: "palette", description: "commands" },
 *   { keys: "ctrl+s", action: "save", description: "save", scope: "editor" },
 * ])
 *
 * keymap.handle(key, editing ? "editor" : undefined) // "save", "palette" or null
 * ```
 * @experimental
 */
function createKeymap(input: readonly KeyBinding[] | KeymapOptions): Keymap {
  const options: KeymapOptions = Array.isArray(input)
    ? { bindings: input as readonly KeyBinding[] }
    : (input as KeymapOptions)
  const bindings = options.bindings
  const disabled = [...(options.disabledScopes ?? [])]
  let compiled = new Map<string, CompiledShortcut>()
  let sweepAt = 64

  function refresh() {
    const next = new Map<string, CompiledShortcut>()
    for (const binding of bindings) {
      for (const shortcut of keysOf(binding)) {
        next.set(shortcut, compiled.get(shortcut) ?? compileShortcut(shortcut))
      }
    }
    compiled = next
    sweepAt = Math.max(compiled.size * 4, 64)
  }

  refresh()

  function isScopeEnabled(scope: string) {
    return disabled.indexOf(scope) < 0
  }

  function applies(binding: KeyBinding, active: readonly string[]) {
    if (binding.scope !== undefined) {
      if (active.indexOf(binding.scope) < 0 || !isScopeEnabled(binding.scope)) {
        return false
      }
    }
    return binding.when ? binding.when() : true
  }

  function compileCached(shortcut: string) {
    let entry = compiled.get(shortcut)
    if (entry === undefined) {
      entry = compileShortcut(shortcut)
      compiled.set(shortcut, entry)
      if (compiled.size > sweepAt) {
        refresh()
      }
    }
    return entry
  }

  function matchesBinding(binding: KeyBinding, key: Key) {
    const keys = binding.keys
    if (typeof keys === "string") {
      return matchesCompiled(key, compileCached(keys))
    }
    for (let i = 0; i < keys.length; i++) {
      if (matchesCompiled(key, compileCached(keys[i]))) {
        return true
      }
    }
    return false
  }

  function scan(key: Key, name: string | undefined, scope?: string | readonly string[]) {
    for (let i = 0; i < bindings.length; i++) {
      const binding = bindings[i]
      if (binding.scope !== name || !matchesBinding(binding, key)) {
        continue
      }
      if (name !== undefined && (!hasScope(scope ?? "", name) || !isScopeEnabled(name))) {
        continue
      }
      if (binding.when && !binding.when()) {
        continue
      }
      return binding.action
    }
    return null
  }

  function handle(key: Key, scope?: string | readonly string[]) {
    if (scope !== undefined) {
      for (let i = 0; i < (typeof scope === "string" ? 1 : scope.length); i++) {
        const name = typeof scope === "string" ? scope : scope[i]
        const action = isScopeEnabled(name) ? scan(key, name, scope) : null
        if (action !== null) {
          return action
        }
      }
    }
    return scan(key, undefined)
  }

  function help(scope?: string | readonly string[]) {
    const active = scopesOf(scope)
    const entries: KeyHelpEntry[] = []
    for (const binding of bindings) {
      if (!binding.description) {
        continue
      }
      if (!applies(binding, active)) {
        continue
      }
      const entry: KeyHelpEntry = {
        action: binding.action,
        keys: [...keysOf(binding)],
        description: binding.description,
      }
      if (binding.scope !== undefined) {
        entry.scope = binding.scope
      }
      entries.push(entry)
    }
    return entries
  }

  function setScopeEnabled(scope: string, enabled: boolean) {
    const at = disabled.indexOf(scope)
    if (!enabled && at < 0) {
      disabled.push(scope)
    } else if (enabled && at >= 0) {
      disabled.splice(at, 1)
    }
  }

  return { handle, help, setScopeEnabled, isScopeEnabled }
}

/**
 * Draws help entries on one line at `rect`, in the muted style, with an ellipsis when the line
 * is wider than the rect. A character wider than the room is never split. Returns the column
 * after the drawn text.
 * @experimental
 */
function drawHelp(
  frame: Frame,
  rect: Rect,
  entries: readonly KeyHelpEntry[],
  options: DrawHelpOptions = {},
) {
  if (rect.columns <= 0 || rect.rows <= 0) {
    return rect.x
  }
  let value = options.empty ?? ""
  if (entries.length > 0) {
    const separator = options.separator ?? " · "
    const hints: string[] = []
    for (const entry of entries) {
      hints.push(`${entry.keys.join(" / ")} ${entry.description}`)
    }
    value = hints.join(separator)
  }
  if (value === "") {
    return rect.x
  }
  return text(
    frame,
    rect.x,
    rect.y,
    truncate(value, rect.columns),
    options.style ?? frame.theme.muted,
    rect,
  )
}

export {
  createKeymap,
  drawHelp,
  type DrawHelpOptions,
  type KeyBinding,
  type KeyHelpEntry,
  type Keymap,
  type KeymapOptions,
}
