import { describe, expect, it } from "vitest"
import { calendarGrid, changeMonth, clinicTime, dayState, demoAppointments, demoSlots, localDay } from "./calendar"

describe("agenda mensual", () => {
  it("empieza el lunes y cubre el cambio de año sin saltos", () => {
    const grid = calendarGrid("2027-01-17")
    expect(grid).toHaveLength(42)
    expect(grid[0]).toBe("2026-12-28")
    expect(grid[41]).toBe("2027-02-07")
    expect(changeMonth("2026-12-31", 1)).toBe("2027-01-01")
  })

  it("usa la fecha y hora de la clínica, no las del navegador", () => {
    expect(localDay(new Date("2027-01-01T03:00:00Z"))).toBe("2026-12-31")
    expect(clinicTime("2027-01-01T15:00:00Z")).toBe("09:00")
  })

  it("distingue jornadas con espacios, completas y cerradas", () => {
    const today = "2026-12-31"
    const slots = demoSlots(calendarGrid("2027-01-01"), demoAppointments(today))
    const weekdays = [1, 2, 3, 4, 5, 6]
    expect(dayState(today, today, slots, weekdays)).toBe("free")
    expect(dayState("2027-01-04", today, slots, weekdays)).toBe("full")
    expect(dayState("2027-01-03", today, slots, weekdays)).toBe("closed")
    expect(dayState("2026-12-30", today, slots, weekdays)).toBe("past")
  })
})
