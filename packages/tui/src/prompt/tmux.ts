// What tmux says about the images it passes on. This module spawns, so only the prompt and the
// command line, which run in a terminal, may import it: the app takes the answer as an option.

import { spawnSync } from "node:child_process"
import { imageTerm } from "../app/app.ts"

/**
 * What tmux answers a command with, or "" when it isn't there or fails.
 * @internal
 */
function askTmux(args: string[]) {
  try {
    const answer = spawnSync("tmux", args, { encoding: "utf8", timeout: 1000 })
    return answer.status === 0 ? (answer.stdout ?? "").trim() : ""
  } catch {
    return ""
  }
}

/**
 * Inside tmux, whether the terminal tmux draws for takes the graphics protocol and tmux passes it
 * on: since 3.3, and only with `allow-passthrough` on. The pane's own TERM names tmux, not the
 * terminal a client draws in, so tmux is asked for it, for this pane and its set of options.
 * @internal
 */
function passthroughOf(
  env: Record<string, string | undefined>,
  ask: (args: string[]) => string = askTmux,
) {
  if (!env.TMUX) {
    return false
  }
  const target = env.TMUX_PANE ? ["-t", env.TMUX_PANE] : []
  if (!imageTerm(ask(["display-message", "-p", ...target, "#{client_termname}"]))) {
    return false
  }
  const allowed = ask(["show-options", "-Apv", ...target, "allow-passthrough"])
  return allowed === "on" || allowed === "all"
}

export { askTmux, passthroughOf }
