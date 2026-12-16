import {
  center,
  defaultTheme,
  Input,
  runApp,
  ScrollArea,
  split,
  text,
  Textarea,
} from "../packages/tui/src/index.ts"

const selectable: Record<string, boolean> = { subject: true, message: true, thread: true }
const subject = { id: "subject", defaultValue: "Design review on Friday" }
const message = {
  id: "message",
  defaultValue: "Let's meet in the studio at two.\nPlease bring your notes and sketches.",
}
const thread = {
  id: "thread",
  lines: [
    "09:12  Ada    Can we move the review to Thursday?",
    "09:15  Lin    The studio is free after lunch.",
    "09:18  Ada    Does it have a whiteboard?",
    "09:20  Lin    Yes. I booked it for two.",
    "09:22  Ada    Great, I'll bring the sketches.",
  ],
}

const app = runApp({
  mouse: true,
  theme: { ...defaultTheme, selection: { bg: "#2356b6", fg: "#ffffff" } },
  view: (frame) => {
    const page = center(frame.rect, 60, 18)
    const [heading, title, body, history, footer] = split(page, "rows", [3, 3, 5, -1, 3])
    const { x } = page
    const { primary, muted } = frame.theme
    text(frame, x, heading.y, "Text selection", { bold: true }, heading)
    function label(name: string, y: number, focused: boolean, enabled: boolean) {
      const caption = `${focused ? ">" : " "} ${name}${enabled ? "" : "   Field selection off"}`
      text(frame, x, y - 1, caption, focused ? primary : muted, page)
    }
    Input.Root(frame, { ...subject, selectable: selectable.subject }, (root) => {
      label("Subject", title.y, root.focusWithin, selectable.subject)
      Input.Field(root, { ...title, rows: 1 })
    })
    Textarea.Root(frame, { ...message, selectable: selectable.message }, (root) => {
      label("Message", body.y, root.focusWithin, selectable.message)
      Textarea.Field(root, { ...body, rows: 3 })
    })
    ScrollArea.Root(frame, { ...thread, selectable: selectable.thread }, (root) => {
      label("Thread", history.y, root.focusWithin, selectable.thread)
      ScrollArea.Viewport(root, history)
    })
    const hint = frame.mouse
      ? "Drag or Shift+arrows   F4 copy   Esc clear or quit"
      : "Terminal drag   Cmd+C to copy on Mac   Esc clear or quit"
    text(frame, x, footer.y + 1, hint, primary, footer)
    const mode = frame.mouse ? "terminal drag + Cmd+C" : "field drag"
    text(frame, x, footer.y + 2, `Tab focus   F2 toggle selection   F3 ${mode}`, muted, footer)
  },
  keys: (key, frame) => {
    if (key.name === "f2") {
      const id = frame.focused.split("/")[0]
      selectable[id] = !selectable[id]
    } else if (key.name === "f3") {
      frame.mouse = !frame.mouse
    } else if (key.name === "f4") {
      app.press("copy")
    } else if (key.name === "escape") {
      app.stop()
    } else {
      return false
    }
    return true
  },
})
