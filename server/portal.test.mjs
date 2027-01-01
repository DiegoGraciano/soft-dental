import { describe, expect, it } from "vitest"
import { handlePortal, validatePortal } from "./portal.mjs"

function fixture() {
  const section = { title: "Tratamientos", description: "" }
  return {
    revision: 0,
    content: { clinicName: "Soft-Dental", welcome: "Bienvenido", tagline: "", phone: "", email: "", address: "",
      mapUrl: "", photos: [], sections: { health: section, aesthetic: section, correction: section },
      hoursTitle: "Horario", footer: "", bookingEnabled: true },
    hours: [{ day: 1, opens: 540, closes: 720 }, { day: 1, opens: 780, closes: 960 }],
    closures: ["2027-01-06", "2027-01-06"],
    services: [{ name: " Limpieza ", category: "health", description: "", minPrice: 600, maxPrice: null, duration: 60, active: true }],
  }
}

describe("configuración pública", () => {
  it("limpia nombres y fechas de cierre sin alterar dos bloques distintos", () => {
    const saved = validatePortal(fixture())
    expect(saved.services[0].name).toBe("Limpieza")
    expect(saved.closures).toEqual(["2027-01-06"])
    expect(saved.hours).toHaveLength(2)
  })

  it("rechaza traslapes, habilitar reservas sin horarios y fechas inexistentes", () => {
    const config = fixture()
    expect(() => validatePortal({ ...config, hours: [config.hours[0], { day: 1, opens: 700, closes: 900 }] })).toThrow(/traslapan/)
    expect(() => validatePortal({ ...config, hours: [] })).toThrow(/horario/)
    expect(() => validatePortal({ ...config, closures: ["2027-02-29"] })).toThrow(/fechas/)
  })

  it("no permite insertar un mapa de un dominio no autorizado", () => {
    const config = fixture()
    config.content.mapUrl = "https://example.org/map"
    expect(() => validatePortal(config)).toThrow(/URL de mapa/)
  })

  it("impide publicar al perfil de recepción", async () => {
    const fail = (_status, message) => { throw new Error(message) }
    await expect(handlePortal({ route: "/api/portal", identify: async () => ({ role: "receptionist" }), fail }))
      .rejects.toThrow(/doctor o el administrador/)
  })

  it("no expone revisiones del editor ni habilita reservas antes de activar el servidor", async () => {
    const config = fixture()
    const db = { query: async () => ({ rows: [{ ...config, publishedAt: "2027-01-01" }] }) }
    const result = await handlePortal({ route: "/api/public-site", db, clinic: "clinic", publicBookingEnabled: false })
    expect(result.content.bookingEnabled).toBe(false)
    expect(result).not.toHaveProperty("revision")
    expect(result).not.toHaveProperty("closures")
  })
})
