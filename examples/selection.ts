import {
  center,
  defaultTheme,
  type Frame,
  Input,
  runApp,
  ScrollArea,
  split,
  text,
  Textarea,
} from "../packages/tui/src/index.ts"

const thread = [
  "09:12  Ada    Can we move the review to Thursday?",
  "09:15  Lin    The studio is free after lunch.",
  "09:18  Ada    Does it have a whiteboard?",
  "09:20  Lin    Yes. I booked it for two.",
  "09:22  Ada    Great, I'll bring the sketches.",
]
const selectable: Record<string, boolean> = { subject: true, message: true, thread: true }
let focusedId = ""

function view(frame: Frame) {
  const page = center(frame.rect, 60, 18)
  const [heading, subjectLabel, subject, messageLabel, message, threadLabel, history, footer] =
    split(page, "rows", [2, 1, 2, 1, 4, 1, -1, 3])
  const x = page.x
  const { primary, muted } = frame.theme
  text(frame, x, heading.y, "Text selection", { bold: true }, heading)
  let selection = false
  focusedId = ""
  function label(id: string, title: string, y: number, focused: boolean) {
    if (focused) {
      focusedId = id
    }
    text(frame, x, y, `${focused ? ">" : " "} ${title}`, focused ? primary : muted, page)
    if (!selectable[id]) {
      text(frame, x + 15, y, "Selection off", muted, page)
    }
  }
  Input.Root(
    frame,
    { id: "subject", defaultValue: "Design review on Friday", selectable: selectable.subject },
    (root) => {
      label("subject", "Subject", subjectLabel.y, root.focusWithin)
      Input.Field(root, { ...subject, rows: 1 })
      selection = root.api.hasSelection()
    },
  )
  Textarea.Root(
    frame,
    {
      id: "message",
      defaultValue: "Let's meet in the studio at two.\nPlease bring your notes and sketches.",
      selectable: selectable.message,
    },
    (root) => {
      label("message", "Message", messageLabel.y, root.focusWithin)
      Textarea.Field(root, { ...message, rows: 3 })
      selection ||= root.api.hasSelection()
    },
  )
  ScrollArea.Root(frame, { id: "thread", lines: thread, selectable: selectable.thread }, (root) => {
    label("thread", "Thread", threadLabel.y, root.focusWithin)
    ScrollArea.Viewport(root, history)
    selection ||= root.api.hasSelection()
  })
  const hint = selection ? "Ctrl+C copy   Esc clear" : "Shift+arrows or drag to select   Esc quit"
  text(frame, x, footer.y + 1, hint, primary, footer)
  text(frame, x, footer.y + 2, "Tab change field   F2 toggle selection here", muted, footer)
}

const app = runApp({
  view,
  mouse: true,
  theme: { ...defaultTheme, selection: { bg: "#2356b6", fg: "#ffffff" } },
  keys: (key) => {
    if (key.name === "f2" && focusedId) {
      selectable[focusedId] = !selectable[focusedId]
      return true
    }
    if (key.name === "escape") {
      app.stop()
      return true
    }
    return false
  },
})
