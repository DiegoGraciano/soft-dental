import { describe, expect, it } from "vitest"
import { createAgendaApi } from "./agenda.mjs"

async function request(path, method = "GET", env = {}) {
  const headers = {}
  let status = 0
  let body
  let skipped = false
  const response = {
    setHeader(key, value) { headers[key] = value },
    writeHead(code, extra = {}) { status = code; Object.assign(headers, extra); return this },
    end(value) { body = value ? JSON.parse(value) : undefined },
  }
  await createAgendaApi(env)({ url: path, method, headers: {} }, response, () => { skipped = true })
  return { status, headers, body, skipped }
}

describe("API Soft-Dental", () => {
  it("separa las rutas de datos del frontend", async () => {
    expect((await request("/")).skipped).toBe(true)
  })

  it("falla sin credenciales y no almacena respuestas de la API", async () => {
    const result = await request("/api/clinic")
    expect(result.status).toBe(503)
    expect(result.headers["Cache-Control"]).toBe("no-store")
  })

  it("no intenta conectarse usando una cuenta propietaria", async () => {
    const result = await request("/api/clinic", "GET", { DATABASE_URL: "postgresql://neondb_owner@example.neon.tech/neondb" })
    expect(result.status).toBe(503)
    expect(result.body.error).toContain("soft_dental_api")
  })

  it("no ejecuta mutaciones a través de GET ni acepta formularios sin JSON", async () => {
    expect((await request("/api/reschedule")).status).toBe(405)
    expect((await request("/api/agenda/reminder", "POST")).status).toBe(415)
  })
})
