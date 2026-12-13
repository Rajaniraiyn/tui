import assert from "node:assert/strict"
import { test } from "node:test"
import {
  Button,
  capturePointer,
  createTestApp,
  definePrimitive,
  Dialog,
  type Frame,
  Input,
  type PrimitiveContext,
  type RootProps,
  split,
  text,
} from "../src/index.ts"

interface MarkerProps extends RootProps {}

// Draws whether it has the focus, and puts the cursor on it while it does.
const Marker = definePrimitive({
  name: "marker",
  state: (_context: PrimitiveContext<MarkerProps>) => ({}),
  api: () => ({}),
  slots: (slot, Root) => {
    const View = slot("view", {
      focusable: true,
      draw: (view) => {
        text(view.frame, view.rect.x, view.rect.y, view.focused ? "focused" : "idle")
        if (view.focused) {
          view.frame.cursor = { x: view.rect.x, y: view.rect.y }
        }
      },
    })
    return { Root, View }
  },
})

interface TabberProps extends RootProps {}

const pressed: string[] = []

const Tabber = definePrimitive({
  name: "tabber",
  state: (_context: PrimitiveContext<TabberProps>) => ({}),
  api: () => ({}),
  slots: (slot, Root) => {
    const View = slot("view", {
      focusable: true,
      acceptsTab: true,
      keys: (key) => {
        if (key.name !== "tab") {
          return false
        }
        pressed.push(key.name)
        return true
      },
      draw: (view) => {
        text(view.frame, view.rect.x, view.rect.y, "tabber")
      },
    })
    return { Root, View }
  },
})

test("an app focuses a root by id, reads the focused part, and hears each change once", () => {
  const events: string[] = []
  const app = createTestApp({
    columns: 20,
    rows: 2,
    view: (frame) => {
      Input.Root(
        frame,
        {
          id: "first",
          onFocus: (details) => events.push(`focus ${details.id} ${details.reason}`),
          onBlur: (details) => events.push(`blur ${details.id} ${details.reason}`),
        },
        (root) => Input.Field(root, { ...frame.rect, rows: 1 }),
      )
      Input.Root(
        frame,
        {
          id: "second",
          onFocus: (details) => events.push(`focus ${details.id} ${details.reason}`),
          onBlur: (details) => events.push(`blur ${details.id} ${details.reason}`),
        },
        (root) => Input.Field(root, { ...frame.rect, y: frame.rect.y + 1, rows: 1 }),
      )
    },
  })
  assert.equal(app.focused(), "first/field")
  assert.deepEqual(events, ["focus first auto"])
  assert.equal(app.focus("second"), true)
  assert.equal(app.focused(), "second/field")
  assert.deepEqual(events, [
    "focus first auto",
    "blur first programmatic",
    "focus second programmatic",
  ])
  // Focusing the same part again is not a change.
  assert.equal(app.focus("second"), true)
  assert.deepEqual(events, [
    "focus first auto",
    "blur first programmatic",
    "focus second programmatic",
  ])
  assert.equal(app.focus("missing"), false)
})

test("Tab and Shift+Tab follow tabIndex, then draw order, and skip disabled parts", () => {
  const app = createTestApp({
    columns: 20,
    rows: 5,
    view: (frame) => {
      const [plain, first, second, third] = split(frame.rect, "rows", [1, 1, 1, -1])
      Input.Root(frame, { id: "plain" }, (root) => Input.Field(root, plain))
      Input.Root(frame, { id: "late", tabIndex: 2 }, (root) => Input.Field(root, first))
      Input.Root(frame, { id: "early", tabIndex: 1 }, (root) => Input.Field(root, second))
      Input.Root(frame, { id: "off", disabled: true }, (root) => Input.Field(root, third))
    },
  })
  // The first part drawn takes the focus when nothing asks for it.
  assert.equal(app.focused(), "plain/field")
  // Parts with a tabIndex come first, lowest first; the rest follow in draw order.
  app.press("tab")
  assert.equal(app.focused(), "early/field")
  app.press("tab")
  assert.equal(app.focused(), "late/field")
  app.press("tab")
  assert.equal(app.focused(), "plain/field")
  app.press("shift+tab")
  assert.equal(app.focused(), "late/field")
})

test("a negative tabIndex stays out of Tab order but focus still reaches it", () => {
  const app = createTestApp({
    columns: 20,
    rows: 3,
    view: (frame) => {
      const [first, second, third] = split(frame.rect, "rows", [1, 1, -1])
      Input.Root(frame, { id: "first" }, (root) => Input.Field(root, first))
      Input.Root(frame, { id: "out", tabIndex: -1 }, (root) => Input.Field(root, second))
      Input.Root(frame, { id: "last" }, (root) => Input.Field(root, third))
    },
  })
  app.press("tab")
  assert.equal(app.focused(), "last/field")
  app.press("tab")
  assert.equal(app.focused(), "first/field")
  assert.equal(app.focus("out"), true)
  assert.equal(app.focused(), "out/field")
})

test("a dialog saves the focus behind it and restores it when it closes", () => {
  const state = { dialog: false }
  const app = createTestApp({
    columns: 24,
    rows: 4,
    view: (frame) => {
      const [behind, front] = split(frame.rect, "rows", [1, -1])
      Input.Root(frame, { id: "editor" }, (root) => Input.Field(root, behind))
      Dialog.Root(frame, { id: "dialog", open: state.dialog, title: "Edit" }, (dialog) =>
        Dialog.Content(dialog, front, (content) => {
          Input.Root(frame, { id: "prompt" }, (root) => Input.Field(root, content.rect))
        }),
      )
    },
  })
  assert.equal(app.focused(), "editor/field")
  state.dialog = true
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "prompt/field")
  state.dialog = false
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "editor/field")
})

test("closing a dialog whose saved part is gone focuses the first eligible part", () => {
  const state = { dialog: false, extra: true }
  const app = createTestApp({
    columns: 24,
    rows: 5,
    view: (frame) => {
      const [first, second, third, front] = split(frame.rect, "rows", [1, 1, 1, -1])
      if (state.extra) {
        Input.Root(frame, { id: "temp" }, (root) => Input.Field(root, first))
      }
      Input.Root(frame, { id: "editor" }, (root) => Input.Field(root, second))
      // Drawn after the editor, so the fallback must not prefer it.
      Input.Root(frame, { id: "eager", autoFocus: true }, (root) => Input.Field(root, third))
      Dialog.Root(frame, { id: "dialog", open: state.dialog }, (dialog) =>
        Dialog.Content(dialog, front, (content) => {
          Input.Root(frame, { id: "prompt" }, (root) => Input.Field(root, content.rect))
        }),
      )
    },
  })
  app.focus("temp")
  assert.equal(app.focused(), "temp/field")
  state.dialog = true
  app.frame.redraw()
  app.settle()
  state.extra = false
  state.dialog = false
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "editor/field")
})

test("nested dialogs restore the focus in order", () => {
  const state = { outer: false, inner: false }
  const app = createTestApp({
    columns: 30,
    rows: 8,
    view: (frame) => {
      const [behind, front] = split(frame.rect, "rows", [1, -1])
      Input.Root(frame, { id: "editor" }, (root) => Input.Field(root, behind))
      Dialog.Root(frame, { id: "outer", open: state.outer }, (outer) =>
        Dialog.Content(outer, front, (content) => {
          Input.Root(frame, { id: "outside-input" }, (root) => Input.Field(root, content.rect))
        }),
      )
      Dialog.Root(frame, { id: "inner", open: state.inner }, (inner) =>
        Dialog.Content(inner, front, (content) => {
          Input.Root(frame, { id: "inside-input" }, (root) => Input.Field(root, content.rect))
        }),
      )
    },
  })
  state.outer = true
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "outside-input/field")
  state.inner = true
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "inside-input/field")
  state.inner = false
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "outside-input/field")
  state.outer = false
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "editor/field")
})

test("a part that accepts Tab gets it; Tab still moves the focus everywhere else", () => {
  pressed.length = 0
  const app = createTestApp({
    columns: 20,
    rows: 2,
    view: (frame) => {
      const [top, bottom] = split(frame.rect, "rows", [1, -1])
      Tabber.Root(frame, { id: "tabber" }, (root) => Tabber.View(root, top))
      Input.Root(frame, { id: "input" }, (root) => Input.Field(root, bottom))
    },
  })
  assert.equal(app.focused(), "tabber/view")
  app.press("tab")
  assert.deepEqual(pressed, ["tab"])
  assert.equal(app.focused(), "tabber/view")
  app.focus("input")
  assert.equal(app.focused(), "input/field")
  app.press("tab")
  assert.equal(app.focused(), "tabber/view")
})

test("autoFocus takes the focus, and callbacks do not fire on every frame", () => {
  const events: string[] = []
  const app = createTestApp({
    columns: 20,
    rows: 2,
    view: (frame) => {
      const [top, bottom] = split(frame.rect, "rows", [1, -1])
      Input.Root(
        frame,
        {
          id: "plain",
          onFocus: (details) => events.push(`focus ${details.id}`),
          onBlur: (details) => events.push(`blur ${details.id}`),
        },
        (root) => Input.Field(root, top),
      )
      Input.Root(
        frame,
        {
          id: "chosen",
          autoFocus: true,
          onFocus: (details) => events.push(`focus ${details.id}`),
          onBlur: (details) => events.push(`blur ${details.id}`),
        },
        (root) => Input.Field(root, bottom),
      )
    },
  })
  assert.equal(app.focused(), "chosen/field")
  assert.deepEqual(events, ["focus chosen"])
  app.type("abc")
  app.press("left")
  app.frame.redraw()
  app.settle()
  app.advance(16)
  assert.deepEqual(events, ["focus chosen"])
})

test("opening and closing a dialog redraws the part that gains and loses the focus", () => {
  const state = { dialog: false }
  const app = createTestApp({
    columns: 20,
    rows: 5,
    view: (frame) => {
      const [behind, front] = split(frame.rect, "rows", [1, -1])
      Marker.Root(frame, { id: "behind" }, (root) => Marker.View(root, behind))
      Dialog.Root(frame, { id: "dialog", open: state.dialog }, (dialog) =>
        Dialog.Content(dialog, front, (content) => {
          Marker.Root(frame, { id: "inside" }, (root) => Marker.View(root, content.rect))
        }),
      )
    },
  })
  assert.equal(app.focused(), "behind/view")
  assert.deepEqual(app.find("focused"), { x: 0, y: 0 })
  assert.equal(app.frame.cursor?.y, 0)

  state.dialog = true
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "inside/view")
  // The part behind is drawn again as unfocused, and the new part as focused, in this frame.
  assert.deepEqual(app.find("idle"), { x: 0, y: 0 })
  assert.ok((app.find("focused")?.y ?? 0) > 0)
  assert.ok((app.frame.cursor?.y ?? 0) > 0)

  state.dialog = false
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "behind/view")
  assert.deepEqual(app.find("focused"), { x: 0, y: 0 })
  assert.equal(app.frame.cursor?.y, 0)
  assert.equal(app.find("idle"), null)
})

test("disabling the last eligible part clears the focus and calls onBlur", () => {
  const events: string[] = []
  const state = { disabled: false }
  const app = createTestApp({
    columns: 20,
    rows: 1,
    view: (frame) => {
      Marker.Root(
        frame,
        {
          id: "only",
          disabled: state.disabled,
          onFocus: (details) => events.push(`focus ${details.reason}`),
          onBlur: (details) => events.push(`blur ${details.reason}`),
        },
        (root) => Marker.View(root, frame.rect),
      )
    },
  })
  assert.equal(app.focused(), "only/view")
  assert.deepEqual(events, ["focus auto"])

  state.disabled = true
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "")
  assert.deepEqual(events, ["focus auto", "blur removed"])
  assert.deepEqual(app.screen(), ["idle"])
})

test("a click reports the click reason to both focus callbacks", () => {
  const events: string[] = []
  const app = createTestApp({
    columns: 20,
    rows: 2,
    mouse: true,
    view: (frame) => {
      const [top, bottom] = split(frame.rect, "rows", [1, -1])
      Marker.Root(
        frame,
        {
          id: "first",
          onFocus: (details) => events.push(`focus ${details.id} ${details.reason}`),
          onBlur: (details) => events.push(`blur ${details.id} ${details.reason}`),
        },
        (root) => Marker.View(root, top),
      )
      Marker.Root(
        frame,
        {
          id: "second",
          onFocus: (details) => events.push(`focus ${details.id} ${details.reason}`),
          onBlur: (details) => events.push(`blur ${details.id} ${details.reason}`),
        },
        (root) => Marker.View(root, bottom),
      )
    },
  })
  assert.equal(app.focused(), "first/view")
  events.length = 0
  app.click(0, 1)
  assert.equal(app.focused(), "second/view")
  assert.deepEqual(events, ["blur first click", "focus second click"])
})

interface PanelProps extends RootProps {
  open: boolean
}

// A modal layer over the screen, with the two parts it draws inside it.
const Panel = definePrimitive({
  name: "panel",
  state: (_context: PrimitiveContext<PanelProps>) => ({}),
  api: () => ({}),
  slots: (slot, Root) => {
    const Content = slot("content", {
      trap: { initialFocus: "second", finalFocus: "editor" },
      present: (content) => content.props.open,
      draw: (content) => text(content.frame, content.rect.x, content.rect.y, "panel"),
    })
    return { Root, Content }
  },
})

test("a layer's initialFocus takes the focus when it opens, and finalFocus when it closes", () => {
  const state = { panel: false }
  const app = createTestApp({
    columns: 24,
    rows: 6,
    view: (frame) => {
      const [editor, other, front] = split(frame.rect, "rows", [1, 1, -1])
      Input.Root(frame, { id: "editor" }, (root) => Input.Field(root, editor))
      Input.Root(frame, { id: "other" }, (root) => Input.Field(root, other))
      Panel.Root(frame, { id: "panel", open: state.panel }, (root) =>
        Panel.Content(root, front, (content) => {
          const [first, second] = split(content.rect, "rows", [1, -1])
          Input.Root(frame, { id: "first" }, (input) => Input.Field(input, first))
          Input.Root(frame, { id: "second" }, (input) => Input.Field(input, second))
        }),
      )
    },
  })
  assert.equal(app.focused(), "editor/field")
  // The focus behind the panel is on another part, so a restore would show the difference.
  app.focus("other")
  state.panel = true
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "second/field", "initialFocus named the part to start on")
  state.panel = false
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "editor/field", "finalFocus named the part to return to")
})

test("a non-modal layer leaves the keys behind it working and hears a press outside it", () => {
  const opened = { menu: true }
  let dismissed = 0
  interface MenuProps extends RootProps {
    open?: boolean
  }
  const Menu = definePrimitive({
    name: "menu",
    state: (_context: PrimitiveContext<MenuProps>) => ({}),
    api: () => ({}),
    slots: (slot, Root) => {
      const Content = slot("content", {
        trap: {
          modal: false,
          // The trigger is part of the layer: a click on it is not outside it.
          contains: (x, y) => (x < 3 && y === 0) || (x >= 5 && x < 9 && y === 2),
          outsidePress: () => {
            dismissed++
            opened.menu = false
            return true
          },
        },
        present: (content) => content.props.open === true,
        draw: (content) => text(content.frame, 5, 2, "menu"),
      })
      return { Root, Content }
    },
  })
  const typed: string[] = []
  const app = createTestApp({
    mouse: true,
    columns: 20,
    rows: 4,
    view: (frame) => {
      Input.Root(frame, { id: "field", onValueChange: (value) => typed.push(value) }, (root) =>
        Input.Field(root, { ...frame.rect, rows: 1 }),
      )
      Menu.Root(frame, { id: "menu", open: opened.menu }, (root) =>
        Menu.Content(root, { x: 5, y: 2, columns: 4, rows: 1 }),
      )
    },
  })
  app.type("a")
  assert.deepEqual(typed, ["a"], "a non-modal layer keeps no keys from the part behind it")
  app.click(1, 0)
  assert.equal(dismissed, 0, "a press on the trigger is not outside the layer")
  app.click(6, 2)
  assert.equal(dismissed, 0, "a press inside the layer is not outside it")
  app.click(15, 3)
  assert.equal(dismissed, 1, "a press outside the layer dismisses it")
  assert.equal(opened.menu, false)
})

interface PopupProps extends RootProps {
  open?: boolean
}

test("a non-modal layer that moves the focus gives it back when it closes", () => {
  const state = { menu: false }
  const Popup = definePrimitive({
    name: "popup",
    state: (_context: PrimitiveContext<PopupProps>) => ({}),
    api: () => ({}),
    slots: (slot, Root) => {
      const Content = slot("content", {
        trap: { modal: false, initialFocus: "second" },
        present: (content) => content.props.open === true,
      })
      return { Root, Content }
    },
  })
  const app = createTestApp({
    columns: 20,
    rows: 3,
    view: (frame) => {
      const [editor, second, front] = split(frame.rect, "rows", [1, 1, -1])
      Input.Root(frame, { id: "editor" }, (root) => Input.Field(root, editor))
      Input.Root(frame, { id: "second" }, (root) => Input.Field(root, second))
      Popup.Root(frame, { id: "popup", open: state.menu }, (root) => Popup.Content(root, front))
    },
  })
  assert.equal(app.focused(), "editor/field")
  state.menu = true
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "second/field", "the layer moved the focus to initialFocus")
  state.menu = false
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "editor/field", "closing gave the focus back")
})

test("a dialog inside a dialog keeps Tab in the inner one, which gives the focus back", () => {
  const state = { inner: false }
  const presses: string[] = []
  const app = createTestApp({
    columns: 26,
    rows: 8,
    view: (frame) => {
      Dialog.Root(frame, { id: "outer", defaultOpen: true }, (outer) =>
        Dialog.Content(outer, frame.rect, (content) => {
          const [top, middle, bottom] = split(content.rect, "rows", [1, -1, 1])
          Button.Root(
            content.frame,
            { id: "before", onPress: () => presses.push("before") },
            (button) => Button.Content(button, top),
          )
          Dialog.Root(content.frame, { id: "inner", open: state.inner }, (inner) =>
            Dialog.Content(inner, middle, (inside) => {
              const [first, second] = split(inside.rect, "rows", [1, -1])
              Button.Root(
                inside.frame,
                { id: "inner-first", onPress: () => presses.push("inner-first") },
                (button) => Button.Content(button, first),
              )
              Button.Root(
                inside.frame,
                { id: "inner-second", onPress: () => presses.push("inner-second") },
                (button) => Button.Content(button, second),
              )
            }),
          )
          Button.Root(
            content.frame,
            { id: "after", onPress: () => presses.push("after") },
            (button) => Button.Content(button, bottom),
          )
        }),
      )
    },
  })
  assert.equal(app.focused(), "before/content", "the dialog alone starts on its first part")
  state.inner = true
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "inner-first/content")
  app.press("enter")
  assert.deepEqual(presses, ["inner-first"])
  app.press("tab")
  assert.equal(app.focused(), "inner-second/content", "Tab stays in the inner dialog")
  app.press("tab")
  assert.equal(app.focused(), "inner-first/content", "Tab wraps inside the inner dialog")
  app.press("enter")
  assert.deepEqual(
    presses,
    ["inner-first", "inner-first"],
    "no button around the inner one took it",
  )
  state.inner = false
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "before/content", "the outer dialog gets the focus back")
  app.press("tab")
  assert.equal(app.focused(), "after/content", "the part drawn after the closed one is back in Tab")
})

test("two dialogs drawn side by side keep Tab in the one on top", () => {
  const state = { front: false }
  const presses: string[] = []
  const app = createTestApp({
    columns: 24,
    rows: 6,
    view: (frame) => {
      Dialog.Root(frame, { id: "back", defaultOpen: true }, (back) =>
        Dialog.Content(back, frame.rect, (content) => {
          const [first, second] = split(content.rect, "rows", [1, -1])
          Button.Root(
            content.frame,
            { id: "behind-one", onPress: () => presses.push("behind-one") },
            (button) => Button.Content(button, first),
          )
          Button.Root(
            content.frame,
            { id: "behind-two", onPress: () => presses.push("behind-two") },
            (button) => Button.Content(button, second),
          )
        }),
      )
      Dialog.Root(frame, { id: "front", open: state.front }, (front) =>
        Dialog.Content(front, frame.rect, (content) => {
          const [first, second] = split(content.rect, "rows", [1, -1])
          Button.Root(
            content.frame,
            { id: "front-one", onPress: () => presses.push("front-one") },
            (button) => Button.Content(button, first),
          )
          Button.Root(
            content.frame,
            { id: "front-two", onPress: () => presses.push("front-two") },
            (button) => Button.Content(button, second),
          )
        }),
      )
    },
  })
  assert.equal(app.focused(), "behind-one/content")
  state.front = true
  app.frame.redraw()
  app.settle()
  assert.equal(app.focused(), "front-one/content")
  app.press("tab")
  assert.equal(app.focused(), "front-two/content")
  app.press("tab")
  assert.equal(app.focused(), "front-one/content", "Tab wraps inside the dialog on top")
  app.press("enter")
  assert.deepEqual(presses, ["front-one"], "no button of the dialog behind took it")
})

interface OverlayProps extends RootProps {
  open?: boolean
}

// A layer that keeps the parts behind it working, with a button of its own.
const Overlay = definePrimitive({
  name: "overlay",
  state: (_context: PrimitiveContext<OverlayProps>) => ({}),
  api: () => ({}),
  slots: (slot, Root) => {
    const Content = slot("content", {
      trap: { modal: false },
      present: (content) => content.props.open === true,
      draw: (content) => {
        Button.Root(content.frame, { id: "overlay-button" }, (button) =>
          Button.Content(button, content.rect),
        )
      },
    })
    return { Root, Content }
  },
})

test("a layer that isn't modal over a dialog leaves the dialog's trap in charge", () => {
  const presses: string[] = []
  const app = createTestApp({
    columns: 24,
    rows: 6,
    view: (frame) => {
      Dialog.Root(frame, { id: "dialog", defaultOpen: true }, (dialog) =>
        Dialog.Content(dialog, { ...frame.rect, rows: 4 }, (content) => {
          const [first, second] = split(content.rect, "rows", [1, -1])
          Button.Root(
            content.frame,
            { id: "first", onPress: () => presses.push("first") },
            (button) => Button.Content(button, first),
          )
          Button.Root(
            content.frame,
            { id: "second", onPress: () => presses.push("second") },
            (button) => Button.Content(button, second),
          )
        }),
      )
      Overlay.Root(frame, { id: "overlay", open: true }, (root) =>
        Overlay.Content(root, { ...frame.rect, y: 4, rows: 2 }),
      )
    },
  })
  assert.equal(app.focused(), "first/content")
  app.press("tab")
  assert.equal(app.focused(), "second/content")
  app.press("tab")
  assert.equal(app.focused(), "first/content", "the dialog under the layer keeps the keys")
  app.press("enter")
  assert.deepEqual(presses, ["first"])
  assert.equal(app.focus("overlay-button"), false, "the layer's own part stays out of the trap")
})

interface SheetProps extends RootProps {
  open?: boolean
}

// A modal whose own part is the one that takes the keys.
const Sheet = definePrimitive({
  name: "sheet",
  state: (_context: PrimitiveContext<SheetProps>) => ({}),
  api: () => ({}),
  slots: (slot, Root) => {
    const Content = slot("content", {
      trap: true,
      focusable: true,
      present: (content) => content.props.open === true,
      keys: (key) => key.name === "enter",
      draw: (content) => text(content.frame, content.rect.x, content.rect.y, "sheet"),
    })
    return { Root, Content }
  },
})

test("a modal's own part sits inside its own trap", () => {
  const app = createTestApp({
    columns: 12,
    rows: 3,
    view: (frame) => {
      Input.Root(frame, { id: "behind" }, (root) => Input.Field(root, { ...frame.rect, rows: 1 }))
      Sheet.Root(frame, { id: "sheet", open: true }, (root) =>
        Sheet.Content(root, { ...frame.rect, y: 1, rows: 2 }),
      )
    },
  })
  assert.equal(app.focused(), "sheet/content")
  assert.equal(app.focus("behind"), false, "the part behind the modal takes no focus")
  app.press("tab")
  assert.equal(app.focused(), "sheet/content", "Tab stays on the modal's own part")
})

test("a part whose id changes on every draw settles instead of drawing forever", () => {
  let drawn = 0
  const app = createTestApp({
    columns: 12,
    rows: 1,
    view: (frame) => {
      drawn++
      Input.Root(frame, { id: `field-${drawn}` }, (root) => Input.Field(root, frame.rect))
    },
  })
  assert.equal(app.focused(), "", "the focus is cleared instead of drawing on")
  const first = drawn
  assert.ok(first < 10, `drew ${first} frames`)
  app.frame.redraw()
  app.settle()
  assert.ok(drawn > first, "the app still draws after it settled")
  assert.equal(app.focused(), "")
})

interface ScrubProps extends RootProps {}

const press = (x: number, y: number) => `\x1b[<0;${x + 1};${y + 1}M`
const drag = (x: number, y: number) => `\x1b[<32;${x + 1};${y + 1}M`
const release = (x: number, y: number) => `\x1b[<0;${x + 1};${y + 1}m`

test("a modal that opens over a captured part ends the capture where it is", () => {
  const reports: string[] = []
  let canceled = 0
  const Scrub = definePrimitive({
    name: "scrub",
    state: (_context: PrimitiveContext<ScrubProps>) => ({}),
    api: () => ({}),
    slots: (slot, Root) => {
      const Content = slot("content", {
        focusable: true,
        mouse: (key, part) => {
          const mouse = key.mouse
          if (mouse?.action !== "press" || mouse.button !== "left") {
            return false
          }
          capturePointer(
            part.frame,
            (dragged) => {
              const at = dragged.mouse
              reports.push(at ? `${at.action} ${at.x}` : dragged.name)
              return true
            },
            { onCancel: () => canceled++ },
          )
          return true
        },
      })
      return { Root, Content }
    },
  })
  const state = { inner: false }
  const app = createTestApp({
    mouse: true,
    columns: 20,
    rows: 6,
    view: (frame) => {
      Dialog.Root(frame, { id: "outer", defaultOpen: true }, (outer) =>
        Dialog.Content(outer, { ...frame.rect, rows: 3 }, (content) =>
          Scrub.Root(content.frame, { id: "scrub" }, (scrub) =>
            Scrub.Content(scrub, { ...content.rect, rows: 1 }),
          ),
        ),
      )
      Dialog.Root(frame, { id: "inner", open: state.inner }, (inner) =>
        Dialog.Content(inner, { ...frame.rect, y: 3, rows: 3 }, (content) =>
          Button.Root(content.frame, { id: "inner-button" }, (button) =>
            Button.Content(button, { ...content.rect, rows: 1 }),
          ),
        ),
      )
    },
  })
  app.input(press(2, 1))
  app.input(drag(3, 1))
  assert.deepEqual(reports, ["drag 3"], "the capture reports while its own dialog is on top")
  state.inner = true
  app.frame.redraw()
  app.settle()
  assert.equal(canceled, 1, "the inner modal ends the capture as it opens")
  assert.equal(app.frame.captureKey, null, "no capture is left to report")
  app.input(drag(5, 1))
  app.input(release(5, 1))
  assert.deepEqual(reports, ["drag 3"], "the part behind the inner modal is sent no drag")
  assert.equal(app.focused(), "inner-button/content", "the inner modal has the focus")
})

test("an app keeps only the instances of the components it draws now", () => {
  let drawn = 0
  const app = createTestApp({
    columns: 12,
    rows: 1,
    view: (frame) => {
      Input.Root(frame, { id: `field-${drawn++}` }, (root) => Input.Field(root, frame.rect))
    },
  })
  for (let frame = 0; frame < 100; frame++) {
    app.frame.redraw()
    app.settle()
  }
  assert.ok(
    app.frame.primitiveCount <= 3,
    `kept ${app.frame.primitiveCount} instances of 300 drawn`,
  )
})

test("a component keeps its state while it's drawn and starts over when it skips a frame", () => {
  let created = 0
  let visible = true
  const Counted = definePrimitive({
    name: "counted",
    state: () => {
      created++
      return {}
    },
    api: () => ({}),
    slots: (slot, Root) => {
      const View = slot("view", { draw: (view) => text(view.frame, 0, 0, "x") })
      return { Root, View }
    },
  })
  const app = createTestApp({
    columns: 4,
    rows: 1,
    view: (frame) => {
      if (visible) {
        Counted.Root(frame, { id: "counted" }, (root) => Counted.View(root, frame.rect))
      }
    },
  })
  assert.equal(created, 1)
  app.frame.redraw()
  app.settle()
  app.frame.redraw()
  app.settle()
  assert.equal(created, 1, "a component drawn every frame keeps its state")
  assert.equal(app.frame.primitiveCount, 1)
  visible = false
  app.frame.redraw()
  app.settle()
  visible = true
  app.frame.redraw()
  app.settle()
  assert.equal(created, 2, "a component that skips a frame starts over")
})

interface BoomProps extends RootProps {}

test("a part that throws leaves no drawing state for the parts drawn after it", () => {
  const Boom = definePrimitive({
    name: "boom",
    state: (_context: PrimitiveContext<BoomProps>) => ({}),
    api: () => ({}),
    slots: (slot, Root) => {
      const Content = slot("content", {
        focusable: true,
        disabled: true,
        keys: (key) => key.name === "enter",
        draw: () => {
          throw new Error("boom")
        },
      })
      return { Root, Content }
    },
  })
  const app = createTestApp({
    columns: 12,
    rows: 2,
    view: (frame) => {
      try {
        Boom.Root(frame, { id: "boom" }, (root) => Boom.Content(root, { ...frame.rect, rows: 1 }))
      } catch {
        text(frame, 0, 0, "gone")
      }
      Input.Root(frame, { id: "field" }, (root) =>
        Input.Field(root, { ...frame.rect, y: 1, rows: 1 }),
      )
    },
  })
  assert.equal(app.focused(), "field/field", "the part drawn after it still takes the focus")
  assert.equal(app.frame.owner, "", "no owner carries over")
  assert.equal(app.frame.blocked, false, "no block carries over")
  assert.equal(app.frame.keysHandler, null, "no keys handler carries over")
  assert.equal(app.frame.keysHandlerOwner, "")
})

test("a capture in a dialog outlives the same component drawing a part outside it", () => {
  const reports: string[] = []
  let canceled = 0
  const Pair = definePrimitive({
    name: "pair",
    state: (_context: PrimitiveContext<RootProps>) => ({}),
    api: () => ({}),
    slots: (slot, Root) => {
      const grab = (name: string) =>
        slot(name, {
          focusable: true,
          mouse: (key, part) => {
            const mouse = key.mouse
            if (mouse?.action !== "press" || mouse.button !== "left") {
              return false
            }
            capturePointer(
              part.frame,
              (dragged) => {
                reports.push(dragged.mouse?.action ?? dragged.name)
                return true
              },
              { onCancel: () => canceled++ },
            )
            return true
          },
        })
      const Inside = grab("inside")
      const Outside = grab("outside")
      return { Root, Inside, Outside }
    },
  })
  const app = createTestApp({
    mouse: true,
    columns: 20,
    rows: 6,
    view: (frame) => {
      Pair.Root(frame, { id: "pair" }, (pair) => {
        Dialog.Root(frame, { id: "dialog", defaultOpen: true }, (dialog) =>
          Dialog.Content(dialog, { ...frame.rect, rows: 3 }, (content) =>
            Pair.Inside(pair, { ...content.rect, rows: 1 }),
          ),
        )
        Pair.Outside(pair, { ...frame.rect, y: 4, rows: 1 })
      })
    },
  })
  app.input(press(2, 1))
  app.input(drag(6, 1))
  assert.deepEqual(reports, ["drag"], "the press in the dialog kept the capture")
  assert.equal(canceled, 0, "the part outside the dialog took no trap")
})

test("a modal that opens over a drag draws the state its cancel changed", () => {
  let open = false
  const Drag = definePrimitive({
    name: "dragstate",
    state: (_context: PrimitiveContext<RootProps>) => ({ dragging: false }),
    api: () => ({}),
    slots: (slot, Root) => {
      const Content = slot("content", {
        mouse: (key, part) => {
          const mouse = key.mouse
          if (mouse?.action !== "press" || mouse.button !== "left") {
            return false
          }
          part.state.dragging = true
          capturePointer(part.frame, () => true, {
            onCancel: () => {
              part.state.dragging = false
            },
          })
          return true
        },
        draw: (content) => {
          const word = content.state.dragging ? "dragging" : "idle"
          text(content.frame, content.rect.x, content.rect.y, word)
        },
      })
      return { Root, Content }
    },
  })
  const app = createTestApp({
    mouse: true,
    columns: 20,
    rows: 3,
    view: (frame) => {
      Drag.Root(frame, { id: "drag" }, (root) => Drag.Content(root, { ...frame.rect, rows: 1 }))
      Dialog.Root(frame, { id: "dialog", open }, (dialog) =>
        Dialog.Content(dialog, { ...frame.rect, y: 1, rows: 2 }, (content) =>
          text(content.frame, content.rect.x, content.rect.y, "dialog"),
        ),
      )
    },
    keys: (key, frame) => {
      if (key.text !== "o") {
        return false
      }
      open = true
      frame.redraw()
      return true
    },
  })
  app.input(press(2, 0))
  assert.equal(app.screen()[0], "dragging")
  app.input("o")
  assert.equal(app.frame.captureKey, null, "the dialog ended the capture")
  assert.equal(app.screen()[0], "idle", "the state the cancel changed drew with no other key")
})

test("a hundred live apps keep their own state for the same primitive", () => {
  let created = 0
  const Counted = definePrimitive({
    name: "counted",
    state: () => {
      created++
      return { n: created }
    },
    api: () => ({}),
    slots: (slot, Root) => {
      const View = slot("view", {
        draw: (view) => text(view.frame, 0, 0, String(view.state.n)),
      })
      return { Root, View }
    },
  })
  const view = (frame: Frame) =>
    Counted.Root(frame, { id: "counted" }, (root) => Counted.View(root, frame.rect))
  const first = createTestApp({ columns: 4, rows: 1, view })
  let last = first
  for (let app = 0; app < 99; app++) {
    last = createTestApp({ columns: 4, rows: 1, view })
  }
  assert.equal(created, 100, "each app made its own component")
  assert.equal(first.screen()[0], "1", "the first app shows its own state")
  assert.equal(last.screen()[0], "100")
  first.frame.redraw()
  first.settle()
  assert.equal(created, 100, "redrawing the first app created nothing")
  assert.equal(first.screen()[0], "1")
  assert.equal(first.frame.primitiveSwaps.length, 1, "one swap, registered once")
})

test("an abandoned app is collected with the components its primitives keep", async () => {
  const collect = typeof globalThis.gc === "function" ? globalThis.gc : null
  const Counted = definePrimitive({
    name: "counted",
    state: () => ({}),
    api: () => ({}),
    slots: (slot, Root) => {
      const View = slot("view", { draw: (view) => text(view.frame, 0, 0, "x") })
      return { Root, View }
    },
  })
  const view = (frame: Frame) =>
    Counted.Root(frame, { id: "counted" }, (root) => Counted.View(root, frame.rect))
  const refs: WeakRef<Frame>[] = []
  for (let app = 0; app < 20; app++) {
    refs.push(new WeakRef(createTestApp({ columns: 4, rows: 1, view }).frame))
  }
  if (collect === null) {
    return
  }
  await new Promise((resolve) => setImmediate(resolve))
  collect()
  await new Promise((resolve) => setImmediate(resolve))
  for (const ref of refs) {
    assert.equal(ref.deref(), undefined, "the frame of an abandoned app was collected")
  }
})
