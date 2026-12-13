import type { Frame, PointerCaptureOptions } from "../app/frame.ts"
import type { Key } from "../terminal/keys.ts"

const MAX_REPLACEMENTS = 8

/**
 * Takes every drag, move and release report from a press until the button is released,
 * wherever the pointer goes: a one-row track or one-column divider keeps dragging outside
 * it. Call it from a part's `mouse` handler while it takes the press. `handler` gets each
 * report and returns whether it took it; the capture ends after the release reaches it.
 * Losing the terminal's focus ends it, and with `cancelOnEscape` Escape ends it before an
 * open dialog or the app sees the key. `onCancel` runs for either. Starting a capture ends
 * the one it replaces first, so that one's `onCancel` runs once.
 */
function startCapture(
  frame: Frame,
  handler: (key: Key) => boolean,
  options?: PointerCaptureOptions,
) {
  const depth = frame.captureDepth ?? 0
  if (depth >= MAX_REPLACEMENTS) {
    return false
  }
  const root = frame.pointerRoot
  const onCancel = options?.onCancel
  const cancelOnEscape = options?.cancelOnEscape === true
  let active = true
  /** Whether an agent step may reach the component that owns the capture. */
  const allowed = () => {
    const check = frame.keysFirstAllowed
    return !check || (root !== "" && check(root))
  }
  const end = (cancel: boolean) => {
    if (!active) {
      return
    }
    active = false
    if (frame.captureEnd === end) {
      frame.captureEnd = null
      frame.captureKey = null
    }
    if (cancel) {
      onCancel?.()
    }
  }
  let replaced = 0
  try {
    while (frame.captureEnd && depth + replaced < MAX_REPLACEMENTS) {
      replaced++
      frame.captureDepth = depth + replaced
      const previous = frame.captureEnd
      frame.captureEnd = null
      frame.captureKey = null
      previous(true)
    }
  } finally {
    frame.captureDepth = depth
  }
  if (frame.captureEnd) {
    return false
  }
  frame.captureKey = (key) => {
    if (!active) {
      return 0
    }
    const mouse = key.mouse
    if (mouse) {
      const action = mouse.action
      if (action === "drag" || action === "move" || action === "release") {
        frame.pointer.x = mouse.x
        frame.pointer.y = mouse.y
        const handled = handler(key)
        if (action === "release") {
          end(false)
        }
        return handled ? 1 : 3
      }
      return 0
    }
    if (key.name === "blur" && allowed()) {
      end(true)
    } else if (key.name === "escape" && cancelOnEscape && allowed()) {
      end(true)
      return 2
    }
    return 0
  }
  frame.captureEnd = end
  frame.captureId = (frame.captureId ?? 0) + 1
  return true
}

/**
 * Starts a capture, installing the behavior on the frame on first use. False when captures are
 * already being replaced too deeply.
 * @experimental
 */
function capturePointer(
  frame: Frame,
  handler: (key: Key) => boolean,
  options?: PointerCaptureOptions,
) {
  installPointerCapture(frame)
  return startCapture(frame, handler, options)
}

/**
 * Installs `frame.capturePointer` and `frame.releasePointer` on first use, so an app that never
 * captures the pointer does not link the behavior. Every capture entry point calls it.
 * @experimental
 */
function installPointerCapture(frame: Frame) {
  if (frame.capturePointer) {
    return
  }
  frame.capturePointer = (handler, options) => startCapture(frame, handler, options)
  frame.releasePointer = () => {
    releasePointer(frame)
  }
}

/**
 * Stops the frame's capture without running its `onCancel`, as a drag that refuses itself does.
 * @experimental
 */
function releasePointer(frame: Frame) {
  if (frame.captureEnd) {
    frame.captureEnd(false)
    return
  }
  frame.captureKey = null
}

export { capturePointer, installPointerCapture, releasePointer }
