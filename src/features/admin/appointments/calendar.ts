export const zone = "America/Mexico_City"
export const localDay = (date = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(date)
export const clinicTime = (date: string) =>
  new Intl.DateTimeFormat("es-MX", {
    timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(date))

export const dateAt = (day: string) => new Date(`${day}T12:00:00Z`)
export const dateKey = (date: Date) => date.toISOString().slice(0, 10)
export function addDays(day: string, offset: number) {
  const date = dateAt(day)
  date.setUTCDate(date.getUTCDate() + offset)
  return dateKey(date)
}
export function changeMonth(day: string, offset: number) {
  const date = dateAt(`${day.slice(0, 7)}-01`)
  date.setUTCMonth(date.getUTCMonth() + offset)
  return dateKey(date)
}
export function calendarGrid(month: string) {
  const first = `${month.slice(0, 7)}-01`
  const offset = (dateAt(first).getUTCDay() + 6) % 7
  return Array.from({ length: 42 }, (_, index) => addDays(first, index - offset))
}
export const weekday = (day: string) => dateAt(day).getUTCDay() || 7

export interface CalendarAppointment {
  id: string
  day: string
  start: string
  name: string
  status: string
  hasEmail: boolean
  reminded: boolean
  patientId?: string
  recordNumber?: number
}
export interface Slot {
  day: string
  start: string
  free: boolean
  blocked?: boolean
}
export interface CalendarData {
  appointments: CalendarAppointment[]
  slots: Slot[]
  weekdays: number[]
  canRemind: boolean
  role?: "admin" | "doctor" | "receptionist"
}

export const demoMinutes = ["09:00", "10:00", "11:00", "12:00", "15:00", "16:00"]
const demoInstant = (day: string, hour: string) => new Date(`${day}T${hour}:00-06:00`).toISOString()
export function demoAppointments(today: string): CalendarAppointment[] {
  const fullDay = Array.from({ length: 7 }, (_, j) => addDays(today, j + 3)).find(day => weekday(day) < 7) ?? addDays(today, 3)
  return [
    { day: today, name: "Mariana López", time: "10:00", status: "confirmed" },
    { day: today, name: "Diego Martínez", time: "12:00", status: "pending" },
    { day: today, name: "Valeria Torres", time: "16:00", status: "confirmed" },
    ...Array.from({ length: 6 }, (_, i) => {
      const day = addDays(today, 2 + i * 3)
      return { day, name: ["Lucía Romero", "Andrés Vega", "Camila Ruiz"][i % 3], time: "11:00", status: "confirmed" }
    }).filter(entry => entry.day !== fullDay && weekday(entry.day) < 7),
    ...demoMinutes.map((time, i) => ({
      day: fullDay,
      name: `Paciente de prueba ${i + 1}`, time, status: "confirmed",
    })),
  ].map((entry, index) => ({
    id: `demo-${index}`, day: entry.day, name: entry.name, start: demoInstant(entry.day, entry.time),
    status: entry.status, hasEmail: true, reminded: false,
  }))
}
export function demoSlots(days: string[], appointments: CalendarAppointment[]) {
  return days.filter(day => weekday(day) !== 7).flatMap(day => demoMinutes.map(time => {
    const start = demoInstant(day, time)
    return { day, start, free: !appointments.some(item => item.day === day && item.start === start && !["cancelled", "no_show"].includes(item.status)) }
  }))
}

export function dayState(day: string, today: string, slots: Slot[], weekdays: number[]) {
  if (day < today) return "past"
  if (slots.some(slot => slot.day === day && slot.free)) return "free"
  const daySlots = slots.filter(slot => slot.day === day)
  if (daySlots.length) return daySlots.every(slot => slot.blocked) ? "closed" : "full"
  return weekdays.includes(weekday(day)) ? "unavailable" : "closed"
}
