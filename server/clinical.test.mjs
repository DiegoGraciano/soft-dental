import { describe, expect, it, vi } from "vitest"
import { handleClinical, handleClinicalAttachment, requireClinicalRole, validateClinicalAttachment, validateTeeth } from "./clinical.mjs"
import { permitsTransition } from "./appointment-status.mjs"

describe("API de expedientes", () => {
  it("impide a recepción acceder al expediente antes de consultar los datos", async () => {
    const query = vi.fn()
    const context = { route: "/api/clinical", enabled: true, identify: async () => ({ role: "receptionist" }), db: { query } }
    await expect(handleClinical(context)).rejects.toMatchObject({ status: 403 })
    expect(query).not.toHaveBeenCalled()
    expect(() => requireClinicalRole("doctor")).not.toThrow()
  })

  it("exige rol clínico también para las descargas", async () => {
    const query = vi.fn()
    await expect(handleClinicalAttachment({
      req: { method: "GET" }, enabled: true, filesEnabled: true, identify: async () => ({ role: "receptionist" }), db: { query },
    })).rejects.toMatchObject({ status: 403 })
    expect(query).not.toHaveBeenCalled()
  })

  it("rechaza adjuntos con un tipo que no corresponde a su cabecera", () => {
    expect(() => validateClinicalAttachment("application/pdf", Buffer.from("texto cualquiera"))).toThrow()
    expect(() => validateClinicalAttachment("text/html", Buffer.from("<html>"))).toThrow()
    expect(() => validateClinicalAttachment("application/pdf", Buffer.from("%PDF-1.7\n"))).not.toThrow()
  })

  it("valida las posiciones FDI y las condiciones del odontograma", () => {
    expect(validateTeeth({ 11: "caries", 48: "resina" })).toEqual([[11, "caries"], [48, "resin"]])
    expect(() => validateTeeth({ 19: "caries" })).toThrow()
    expect(() => validateTeeth({ 16: "condition" })).toThrow()
  })

  it("limita la desactivación al administrador", async () => {
    await expect(handleClinical({
      route: "/api/patient/deactivate", identify: async () => ({ role: "doctor" }), enabled: true,
    })).rejects.toMatchObject({ status: 403 })
  })
})

describe("agenda clínica", () => {
  it("distingue registrar llegada de iniciar y concluir una consulta", () => {
    expect(permitsTransition("confirmed", "waiting", "receptionist")).toBe(true)
    expect(permitsTransition("confirmed", "in_progress", "receptionist")).toBe(false)
    expect(permitsTransition("confirmed", "in_progress", "doctor")).toBe(true)
    expect(permitsTransition("in_progress", "completed", "doctor")).toBe(true)
    expect(permitsTransition("completed", "waiting", "admin")).toBe(false)
  })
})
