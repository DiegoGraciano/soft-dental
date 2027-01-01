const transitions = {
  pending: ["confirmed", "waiting", "cancelled", "no_show"],
  confirmed: ["waiting", "in_progress", "cancelled", "no_show"],
  waiting: ["in_progress", "cancelled", "no_show"],
  in_progress: ["completed", "cancelled"],
}

export function permitsTransition(current, next, role) {
  return typeof current === "string" && Object.hasOwn(transitions, current)
    && transitions[current].includes(next)
    && (role === "doctor" || role === "admin" ||
      (role === "receptionist" && current !== "in_progress" && !["in_progress", "completed"].includes(next)))
}
