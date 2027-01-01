export const groups = ["health", "aesthetic", "correction"] as const
export type Group = typeof groups[number]
export const dayNames = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]
export interface PublicContent {
  clinicName: string
  welcome: string
  tagline: string
  phone: string
  email: string
  address: string
  mapUrl: string
  photos: { url: string; alt: string }[]
  sections: Record<Group, { title: string; description: string }>
  hoursTitle: string
  footer: string
  bookingEnabled: boolean
}
export interface Service {
  id?: string
  name: string
  description: string
  category: Group
  minPrice: number
  maxPrice: number | null
  duration: number
  active: boolean
}
export interface Hours { day: number; opens: number; closes: number }
export interface Portal {
  revision: number
  publishedAt: string | null
  content: PublicContent
  hours: Hours[]
  closures: string[]
  services: Service[]
}
export const defaultContent: PublicContent = {
  clinicName: "Soft-Dental",
  welcome: "Bienvenido a",
  tagline: "Tu sonrisa, nuestra pasión. Cuidado dental de excelencia en un ambiente sereno y profesional.",
  phone: "",
  email: "",
  address: "",
  mapUrl: "",
  photos: [],
  sections: {
    health: { title: "Salud y Prevención", description: "Cuidado y prevención para mantener tu salud dental." },
    aesthetic: { title: "Estética y Diseño", description: "Tratamientos para realzar tu sonrisa." },
    correction: { title: "Corrección y Restauración", description: "Recupera la funcionalidad y armonía de tu mordida." },
  },
  hoursTitle: "Horario de atención",
  footer: "Todos los derechos reservados",
  bookingEnabled: false,
}

export const initialServices: Service[] = ([
  ["Limpieza", "health", 600, null, 60], ["Guarda oclusal", "health", 600, null, 45],
  ["Tratamiento periodontal", "health", 1500, null, 60], ["Extracción", "health", 800, 2500, 60],
  ["Blanqueamiento", "aesthetic", 2500, null, 60], ["Carillas de resina", "aesthetic", 1000, 2000, 60],
  ["Resinas", "aesthetic", 1000, null, 60], ["Endodoncia", "correction", 3500, null, 90],
  ["Prótesis fija", "correction", 4500, null, 60], ["Prótesis removible", "correction", 3000, null, 60],
  ["Brackets", "correction", 5000, null, 60], ["Implantes", "correction", 25000, null, 90],
] as const).map(([name, category, minPrice, maxPrice, duration]) =>
  ({ name, description: "", category, minPrice, maxPrice, duration, active: true }))

export function showMinute(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
}
export function parseMinute(value: string) {
  const [h, m] = value.split(":").map(Number)
  return h * 60 + m
}
export function publicHours(hours: Hours[]) {
  return dayNames.map((day, i) => {
    const blocks = hours.filter(row => row.day === i + 1).sort((a, b) => a.opens - b.opens)
    return { day, open: blocks.length > 0, hours: blocks.map(item => `${showMinute(item.opens)} – ${showMinute(item.closes)}`).join(" / ") || "Cerrado" }
  })
}
