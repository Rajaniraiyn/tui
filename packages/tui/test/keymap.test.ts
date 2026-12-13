import assert from "node:assert/strict"
import { test } from "node:test"
import {
  createKeymap,
  createKeyReader,
  createTestApp,
  drawHelp,
  type Key,
  type KeyBinding,
  type KeyHelpEntry,
  matchesShortcut,
  widthOf,
} from "../src/index.ts"

const read = (input: string) => createKeyReader().read(input)[0] as Key
const ctrlK = read("\x0b")
const ctrlS = read("\x13")
const f2 = read("\x1b[12~")

test("a focused scope wins over a global binding, and a false when falls through", () => {
  let editing = true
  const keymap = createKeymap([
    { keys: "ctrl+k", action: "palette", description: "commands" },
    {
      keys: "ctrl+k",
      action: "complete",
      description: "complete",
      scope: "editor",
      when: () => editing,
    },
  ])
  assert.equal(keymap.handle(ctrlK, "editor"), "complete")
  assert.equal(keymap.handle(ctrlK), "palette")
  editing = false
  assert.equal(keymap.handle(ctrlK, "editor"), "palette")
  assert.equal(keymap.handle(ctrlK, "preview"), "palette")
  assert.equal(keymap.handle(ctrlS), null)
})

test("every key in a binding runs its action, and scopes nest innermost first", () => {
  const keymap = createKeymap({
    bindings: [
      { keys: ["ctrl+s", "f2"], action: "save", description: "save" },
      { keys: "ctrl+k", action: "palette", scope: "window" },
      { keys: "ctrl+k", action: "complete", scope: "editor" },
      { keys: "ctrl+k", action: "copy", scope: "dialog" },
    ],
  })
  assert.equal(keymap.handle(ctrlS), "save")
  assert.equal(keymap.handle(f2), "save")
  assert.equal(keymap.handle(ctrlK, ["dialog", "editor", "window"]), "copy")
  assert.equal(keymap.handle(ctrlK, ["editor", "window"]), "complete")
  assert.equal(keymap.handle(ctrlK, "window"), "palette")
})

test("a disabled scope is skipped, by option and while the app runs", () => {
  const bindings: KeyBinding[] = [
    { keys: "ctrl+k", action: "palette", description: "commands" },
    { keys: "ctrl+k", action: "complete", description: "complete", scope: "editor" },
  ]
  const keymap = createKeymap({ bindings, disabledScopes: ["editor"] })
  assert.equal(keymap.isScopeEnabled("editor"), false)
  assert.equal(keymap.handle(ctrlK, "editor"), "palette")
  assert.deepEqual(
    keymap.help("editor").map((entry) => entry.action),
    ["palette"],
  )
  keymap.setScopeEnabled("editor", true)
  assert.equal(keymap.isScopeEnabled("editor"), true)
  assert.equal(keymap.handle(ctrlK, "editor"), "complete")
  keymap.setScopeEnabled("editor", false)
  assert.equal(keymap.handle(ctrlK, "editor"), "palette")
})

test("help lists active bindings with descriptions, in declaration order", () => {
  const keymap = createKeymap([
    { keys: "ctrl+k", action: "palette", description: "commands" },
    { keys: "ctrl+s", action: "save", description: "save", scope: "editor" },
    { keys: "ctrl+q", action: "quit" },
    {
      keys: "ctrl+d",
      action: "duplicate",
      description: "duplicate",
      scope: "editor",
      when: () => false,
    },
    { keys: "ctrl+j", action: "next", description: "next" },
  ])
  const expected: KeyHelpEntry[] = [
    { keys: ["ctrl+k"], action: "palette", description: "commands" },
    { keys: ["ctrl+s"], action: "save", description: "save", scope: "editor" },
    { keys: ["ctrl+j"], action: "next", description: "next" },
  ]
  assert.deepEqual(keymap.help("editor"), expected)
  assert.deepEqual(
    keymap.help().map((entry) => entry.action),
    ["palette", "next"],
  )
})

test("drawHelp draws one muted line and never splits a wide character", () => {
  const entries: KeyHelpEntry[] = [
    { keys: ["ctrl+k"], action: "palette", description: "打开命令面板" },
  ]
  const app = createTestApp({
    columns: 12,
    rows: 1,
    view: (frame) => {
      drawHelp(frame, frame.rect, entries)
    },
  })
  const line = app.screen()[0] ?? ""
  assert.equal(line, "ctrl+k 打开…")
  assert.equal(widthOf(line), 12)
  assert.equal(app.cell(0, 0).dim, true)

  const narrow = createTestApp({
    columns: 1,
    rows: 1,
    view: (frame) => {
      drawHelp(frame, frame.rect, entries)
    },
  })
  assert.deepEqual(narrow.screen(), ["…"])
})

test("drawHelp puts a separator between hints and follows the rect", () => {
  const entries: KeyHelpEntry[] = [
    { keys: ["ctrl+k"], action: "palette", description: "commands" },
    { keys: ["ctrl+s", "f2"], action: "save", description: "save", scope: "editor" },
  ]
  const app = createTestApp({
    columns: 40,
    rows: 2,
    view: (frame) => {
      drawHelp(frame, { x: 2, y: 1, columns: 36, rows: 1 }, entries)
      drawHelp(frame, { x: 0, y: 0, columns: 10, rows: 1 }, [])
    },
  })
  assert.deepEqual(app.screen(), ["", "  ctrl+k commands · ctrl+s / f2 save"])
  const options = createTestApp({
    columns: 20,
    rows: 1,
    view: (frame) => {
      drawHelp(frame, frame.rect, entries, { separator: " | ", empty: "no keys" })
    },
  })
  assert.deepEqual(options.screen(), ["ctrl+k commands | c…"])

  const empty = createTestApp({
    columns: 10,
    rows: 1,
    view: (frame) => {
      drawHelp(frame, frame.rect, [], { empty: "no keys" })
    },
  })
  assert.deepEqual(empty.screen(), ["no keys"])
})

const namedKeys = [
  "enter",
  "newline",
  "tab",
  "backspace",
  "delete",
  "insert",
  "escape",
  "up",
  "down",
  "left",
  "right",
  "home",
  "end",
  "pageup",
  "pagedown",
  "f1",
  "f6",
  "f12",
  "paste",
  "reply",
  "shift",
  "ctrl",
  "alt",
  "focus",
  "blur",
  "mouse",
] as const

const charTexts = [
  "a",
  "A",
  "z",
  "Z",
  "k",
  "K",
  "0",
  "9",
  "!",
  "?",
  "+",
  "-",
  "=",
  ",",
  ".",
  ";",
  "'",
  "/",
  "[",
  "]",
  "\\",
  "`",
  " ",
  "space",
  "up",
  "ab",
  "",
  "é",
  "É",
  "İ",
  "i̇",
  "ß",
] as const

const shortcutTargets = [
  "a",
  "A",
  "z",
  "k",
  "K",
  "0",
  "9",
  "!",
  "?",
  "+",
  "-",
  "=",
  ",",
  ".",
  ";",
  "'",
  "/",
  "[",
  "]",
  "\\",
  "`",
  "space",
  "Space",
  "enter",
  "Escape",
  "tab",
  "up",
  "f1",
  "f12",
  "newline",
  "ctrl",
  "alt",
  "shift",
  "paste",
  "char",
  "é",
  "É",
  "İ",
  "i̇",
] as const

const shortcutPrefixes = [
  "",
  "ctrl+",
  "alt+",
  "shift+",
  "ctrl+alt+",
  "ctrl+shift+",
  "alt+shift+",
  "ctrl+alt+shift+",
  "ctrl+ctrl+",
  "cmd+",
  "meta+",
  "control+",
] as const

function keyOf(name: Key["name"], text: string, ctrl: boolean, alt: boolean, shift: boolean) {
  const key: Key = {
    name,
    text,
    base: name === "char" ? text.toLowerCase() : name,
    event: "press",
    ctrl,
    alt,
    shift,
    alone: true,
  }
  return key
}

function allKeys() {
  const keys: Key[] = []
  for (let mask = 0; mask < 8; mask++) {
    const ctrl = (mask & 1) !== 0
    const alt = (mask & 2) !== 0
    const shift = (mask & 4) !== 0
    for (const name of namedKeys) {
      keys.push(keyOf(name, name, ctrl, alt, shift))
    }
    for (const text of charTexts) {
      keys.push(keyOf("char", text, ctrl, alt, shift))
    }
  }
  const reader = createKeyReader()
  for (const input of [
    "\x0b",
    "\x1b[Z",
    " ",
    "\x1b[12~",
    "\x1b[1;5C",
    "\x1b[1;2A",
    "\x1b[97;2;65u",
    "\x00",
    "\x1b[32;6u",
    "\x1bx",
    "\x1b[A",
  ]) {
    keys.push(reader.read(input)[0] as Key)
  }
  return keys
}

function referenceDispatch(
  bindings: readonly KeyBinding[],
  key: Key,
  scope: string | readonly string[] | undefined,
  disabled: readonly string[],
) {
  const active = scope === undefined ? [] : typeof scope === "string" ? [scope] : scope
  const matchesBinding = (binding: KeyBinding) => {
    const shortcuts = typeof binding.keys === "string" ? [binding.keys] : binding.keys
    for (let i = 0; i < shortcuts.length; i++) {
      if (matchesShortcut(key, shortcuts[i])) {
        return true
      }
    }
    return false
  }
  const applies = (binding: KeyBinding) => {
    if (binding.scope !== undefined) {
      if (active.indexOf(binding.scope) < 0 || disabled.indexOf(binding.scope) >= 0) {
        return false
      }
    }
    return binding.when === undefined || binding.when()
  }
  for (const name of active) {
    if (disabled.indexOf(name) >= 0) {
      continue
    }
    for (const binding of bindings) {
      if (binding.scope === name && matchesBinding(binding) && applies(binding)) {
        return binding.action
      }
    }
  }
  for (const binding of bindings) {
    if (binding.scope === undefined && matchesBinding(binding) && applies(binding)) {
      return binding.action
    }
  }
  return null
}

test("compiled matching agrees with matchesShortcut on every key and shortcut", () => {
  const keys = allKeys()
  const shortcuts: string[] = []
  for (const prefix of shortcutPrefixes) {
    for (const target of shortcutTargets) {
      shortcuts.push(prefix + target)
    }
  }
  for (const edge of ["ctrl", "ctrl++", " ", "", "CTRL+K", "Ctrl+Space", "alt+ALT+a"]) {
    shortcuts.push(edge)
  }
  for (const shortcut of shortcuts) {
    const keymap = createKeymap([{ keys: shortcut, action: "hit" }])
    for (const key of keys) {
      assert.equal(
        keymap.handle(key) === "hit",
        matchesShortcut(key, shortcut),
        JSON.stringify({
          shortcut,
          name: key.name,
          text: key.text,
          ctrl: key.ctrl,
          alt: key.alt,
          shift: key.shift,
        }),
      )
    }
  }
})

test("compiled dispatch agrees with matchesShortcut across scopes, order and when", () => {
  const keys = allKeys()
  let editing = true
  const bindings: KeyBinding[] = [
    { keys: ["ctrl+k", "f2"], action: "palette", description: "commands" },
    {
      keys: "ctrl+k",
      action: "complete",
      description: "complete",
      scope: "editor",
      when: () => editing,
    },
    { keys: ["shift+tab", "escape"], action: "leave", scope: "dialog" },
    { keys: "space", action: "insert" },
    { keys: "a", action: "letter" },
    { keys: ["shift+A", "ctrl+shift+a"], action: "upper", scope: "editor" },
    { keys: "!", action: "bang" },
    { keys: "ctrl+alt+shift+x", action: "combo" },
    { keys: "ctrl+k", action: "never", when: () => false },
    { keys: "meta+k", action: "plain-k" },
  ]
  const scopes: (string | readonly string[] | undefined)[] = [
    undefined,
    "editor",
    "dialog",
    "preview",
    ["dialog", "editor"],
    ["editor", "dialog"],
    ["preview", "editor"],
    ["editor", "editor"],
    ["dialog", "dialog", "editor"],
  ]
  const keymap = createKeymap({ bindings, disabledScopes: ["dialog"] })
  for (const enabled of [true, false]) {
    editing = enabled
    for (const scope of scopes) {
      for (const key of keys) {
        assert.equal(
          keymap.handle(key, scope),
          referenceDispatch(bindings, key, scope, ["dialog"]),
          JSON.stringify({
            name: key.name,
            text: key.text,
            ctrl: key.ctrl,
            alt: key.alt,
            shift: key.shift,
            scope,
            editing,
          }),
        )
      }
    }
  }
})

test("help reports each shortcut exactly as written", () => {
  const keymap = createKeymap([
    { keys: ["Ctrl+K", "F2", "shift+Space"], action: "palette", description: "commands" },
  ])
  assert.deepEqual(
    keymap.help().map((entry) => entry.keys),
    [["Ctrl+K", "F2", "shift+Space"]],
  )
})

test("bindings, keys, scopes and actions changed after creation stay live", () => {
  const ctrlO = read("\x0f")
  const keys = ["ctrl+k"]
  const binding: KeyBinding = { keys, action: "palette", description: "commands" }
  const bindings: KeyBinding[] = [binding]
  const keymap = createKeymap(bindings)

  assert.equal(keymap.handle(ctrlK), "palette")
  assert.equal(keymap.handle(ctrlS), null)

  keys.push("ctrl+s")
  assert.equal(keymap.handle(ctrlS), "palette")

  binding.keys = "ctrl+o"
  assert.equal(keymap.handle(ctrlK), null)
  assert.equal(keymap.handle(ctrlO), "palette")

  binding.scope = "editor"
  assert.equal(keymap.handle(ctrlO), null)
  assert.equal(keymap.handle(ctrlO, "editor"), "palette")
  assert.deepEqual(keymap.help(), [])
  assert.deepEqual(
    keymap.help("editor").map((entry) => [entry.action, entry.scope]),
    [["palette", "editor"]],
  )

  binding.action = "commands"
  assert.equal(keymap.handle(ctrlO, "editor"), "commands")
  assert.equal(keymap.help("editor")[0]?.action, "commands")

  bindings.push({ keys: "ctrl+s", action: "save" })
  assert.equal(keymap.handle(ctrlS), "save")

  bindings.length = 1
  assert.equal(keymap.handle(ctrlS), null)
})

test("when runs with its binding as this", () => {
  const seen: string[] = []
  const keymap = createKeymap([
    {
      keys: "ctrl+k",
      action: "palette",
      when() {
        seen.push(this.action)
        return this.action === "palette"
      },
    },
    { keys: "ctrl+k", action: "other" },
  ])
  assert.equal(keymap.handle(ctrlK), "palette")
  assert.deepEqual(seen, ["palette"])
})

test("a when that disables its own scope stops the rest of that scope", () => {
  const keymap = createKeymap([
    {
      keys: "ctrl+k",
      action: "first",
      scope: "editor",
      when: () => {
        keymap.setScopeEnabled("editor", false)
        return false
      },
    },
    { keys: "ctrl+k", action: "second", scope: "editor" },
    { keys: "ctrl+k", action: "global" },
  ])
  assert.equal(keymap.handle(ctrlK, "editor"), "global")
  assert.equal(keymap.isScopeEnabled("editor"), false)
  keymap.setScopeEnabled("editor", true)
  assert.equal(keymap.handle(ctrlK, "editor"), "global")
})

test("300 non-ASCII keys match with no lowercasing", (t) => {
  const chars: string[] = []
  const seen = new Set<string>()
  for (let cp = 0x80; cp <= 0x10ffff && chars.length < 300; cp++) {
    if ((cp >= 0xd800 && cp <= 0xdfff) || cp === 0x212a) {
      continue
    }
    const char = String.fromCodePoint(cp)
    const lower = char.toLowerCase()
    if (lower !== char && !seen.has(lower)) {
      seen.add(lower)
      chars.push(char)
    }
  }
  const asciiMap = createKeymap([{ keys: "k", action: "kelvin" }])
  const unicodeMap = createKeymap(chars.map((char, i) => ({ keys: char, action: "a" + i })))
  const keys = chars.map((char) => keyOf("char", char, false, false, false))
  for (const key of keys) {
    assert.equal(asciiMap.handle(key), null)
    unicodeMap.handle(key)
  }
  const lower = t.mock.method(String.prototype, "toLowerCase")
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < keys.length; i++) {
      assert.equal(asciiMap.handle(keys[i]), null)
      assert.equal(unicodeMap.handle(keys[i]), "a" + i)
    }
  }
  assert.equal(lower.mock.callCount(), 0)
})

test("duplicate disabled scopes need every enable call", () => {
  const keymap = createKeymap({
    bindings: [{ keys: "ctrl+k", action: "save", scope: "editor" }],
    disabledScopes: ["editor", "editor"],
  })
  assert.equal(keymap.isScopeEnabled("editor"), false)
  keymap.setScopeEnabled("editor", true)
  assert.equal(keymap.isScopeEnabled("editor"), false)
  keymap.setScopeEnabled("editor", true)
  assert.equal(keymap.isScopeEnabled("editor"), true)
})

test("a when that removes its scope from the active array stops the rest", () => {
  const scopes = ["editor"]
  const keymap = createKeymap([
    {
      keys: "ctrl+k",
      action: "first",
      scope: "editor",
      when: () => {
        scopes.pop()
        return false
      },
    },
    { keys: "ctrl+k", action: "second", scope: "editor" },
    { keys: "ctrl+k", action: "global" },
  ])
  assert.equal(keymap.handle(ctrlK, scopes), "global")
})

test("replacing a live shortcut past the sweep threshold keeps matching", () => {
  const binding: KeyBinding = { keys: "a", action: "letter" }
  const keymap = createKeymap([binding])
  const key = read("a")
  for (let i = 0; i < 400; i++) {
    binding.keys = "ctrl+" + i
    keymap.handle(key)
  }
  binding.keys = "ctrl+k"
  assert.equal(keymap.handle(ctrlK), "letter")
  binding.keys = "a"
  assert.equal(keymap.handle(key), "letter")
})

test("a static keymap with 300 bindings never evicts", (t) => {
  const bindings: KeyBinding[] = []
  for (let i = 0; i < 300; i++) {
    bindings.push({ keys: "ctrl+alt+shift+" + i, action: "a" + i })
  }
  const keymap = createKeymap(bindings)
  const keys: Key[] = []
  for (let i = 0; i < 300; i++) {
    keys.push(keyOf("char", String(i), true, true, true))
  }
  const lower = t.mock.method(String.prototype, "toLowerCase")
  const clear = t.mock.method(Map.prototype, "clear")
  const remove = t.mock.method(Map.prototype, "delete")
  for (let i = 0; i < 300; i++) {
    assert.equal(keymap.handle(keys[i]), "a" + i)
  }
  assert.equal(lower.mock.callCount(), 0)
  assert.equal(clear.mock.callCount(), 0)
  assert.equal(remove.mock.callCount(), 0)
})

test("appending 300 live bindings keeps every shortcut cached", (t) => {
  const bindings: KeyBinding[] = []
  const keymap = createKeymap(bindings)
  for (let i = 0; i < 300; i++) {
    bindings.push({ keys: "ctrl+alt+shift+" + i, action: "a" + i })
  }
  const miss = read("a")
  assert.equal(keymap.handle(miss), null)
  const lower = t.mock.method(String.prototype, "toLowerCase")
  const clear = t.mock.method(Map.prototype, "clear")
  const remove = t.mock.method(Map.prototype, "delete")
  assert.equal(keymap.handle(miss), null)
  assert.equal(lower.mock.callCount(), 0)
  assert.equal(clear.mock.callCount(), 0)
  assert.equal(remove.mock.callCount(), 0)
})

test("Kelvin, sharp s and dotted I match their lowercase", () => {
  const keymap = createKeymap([
    { keys: "k", action: "kelvin" },
    { keys: "ẞ", action: "sharp" },
    { keys: "İ", action: "dotted" },
  ])
  assert.equal(keymap.handle(keyOf("char", "\u212a", false, false, false)), "kelvin")
  assert.equal(keymap.handle(keyOf("char", "ẞ", false, false, false)), "sharp")
  assert.equal(keymap.handle(keyOf("char", "İ", false, false, false)), "dotted")
})

test("non-ASCII dispatch never scans Unicode", (t) => {
  const keymap = createKeymap([{ keys: "é", action: "accent" }])
  const key = keyOf("char", "É", false, false, false)
  const from = t.mock.method(String, "fromCodePoint")
  assert.equal(keymap.handle(key), "accent")
  assert.equal(from.mock.callCount(), 0)
})

test("multi-code-point keys match without lowercasing", (t) => {
  const cases: [string, string][] = [
    ["ΑΣ", "ας"],
    ["ΣΑ", "σα"],
    ["Aİ", "ai\u0307"],
    ["É\u0301", "é\u0301"],
  ]
  const keymaps = cases.map(([keys]) => createKeymap([{ keys, action: "match" }]))
  const keys = cases.map(([, typed]) => keyOf("char", typed, false, false, false))
  for (let i = 0; i < cases.length; i++) {
    assert.equal(keymaps[i].handle(keys[i]), "match")
  }
  const lower = t.mock.method(String.prototype, "toLowerCase")
  for (let i = 0; i < cases.length; i++) {
    assert.equal(keymaps[i].handle(keys[i]), "match")
  }
  assert.equal(lower.mock.callCount(), 0)
})

test("final sigma follows its context", (t) => {
  const cases: [string, string, string][] = [
    ["ΑΣ", "ας", "ασ"],
    ["ΣΑ", "σα", "ςα"],
    ["Σ", "σ", "ς"],
    ["Α\u0301Σ", "α\u0301ς", "α\u0301σ"],
    ["Α'Σ", "α'ς", "α'σ"],
    ["ΑΣ'Β", "ασ'β", "ας'β"],
  ]
  const positive = cases.map(([, target]) => createKeymap([{ keys: target, action: "match" }]))
  const negative = cases.map(([, , target]) => createKeymap([{ keys: target, action: "match" }]))
  const keys = cases.map(([typed]) => keyOf("char", typed, false, false, false))
  for (let i = 0; i < cases.length; i++) {
    assert.equal(positive[i].handle(keys[i]), "match")
    assert.equal(negative[i].handle(keys[i]), null)
  }
  const lower = t.mock.method(String.prototype, "toLowerCase")
  for (let i = 0; i < cases.length; i++) {
    assert.equal(positive[i].handle(keys[i]), "match")
    assert.equal(negative[i].handle(keys[i]), null)
  }
  assert.equal(lower.mock.callCount(), 0)
})

test("a binding with 300 shortcuts does not thrash the cache", (t) => {
  const shortcuts: string[] = []
  for (let i = 0; i < 300; i++) {
    shortcuts.push("ctrl+alt+shift+" + i)
  }
  const binding: KeyBinding = { keys: shortcuts, action: "letter" }
  const keymap = createKeymap([binding])
  const miss = read("a")
  const set = t.mock.method(Map.prototype, "set")
  for (let i = 0; i < 500; i++) {
    shortcuts[0] = "ctrl+alt+shift+x" + i
    keymap.handle(miss)
  }
  const count = set.mock.callCount()
  set.mock.restore()
  assert.ok(count <= 600)
})
