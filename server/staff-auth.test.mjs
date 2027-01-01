import { beforeAll, describe, expect, it, vi } from "vitest"
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose"
import { createStaffAuthorizer, makeAuth0Verifier } from "./staff-auth.mjs"

const config = { issuer: "https://test.auth0.com/", audience: "https://soft-dental-dev/api", clientId: "test-spa" }
const settings = { VITE_AUTH0_DOMAIN: "test.auth0.com", VITE_AUTH0_AUDIENCE: config.audience, VITE_AUTH0_CLIENT_ID: config.clientId }
let keyPair
let verify

beforeAll(async () => {
  keyPair = await generateKeyPair("RS256")
  const jwk = await exportJWK(keyPair.publicKey)
  verify = makeAuth0Verifier(config, createLocalJWKSet({ keys: [{ ...jwk, kid: "test-key", alg: "RS256" }] }))
})

function signed(overrides = {}) {
  return new SignJWT({ azp: config.clientId, ...overrides.claims })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(overrides.issuer ?? config.issuer)
    .setAudience(overrides.aud ?? config.audience)
    .setSubject(overrides.sub ?? "auth0|staff-test")
    .setIssuedAt()
    .setExpirationTime(overrides.exp ?? "5m")
    .sign(keyPair.privateKey)
}

describe("acceso Auth0", () => {
  it("acepta la identidad de un token de acceso firmado para el panel", async () => {
    await expect(verify(await signed())).resolves.toBe("auth0|staff-test")
  })

  it("rechaza otro emisor, audiencia, cliente y sesiones vencidas", async () => {
    for (const invalid of [
      { issuer: "https://other.auth0.com/" }, { aud: config.clientId },
      { claims: { azp: "another-app" } }, { exp: Math.floor(Date.now() / 1000) - 60 },
    ]) {
      await expect(verify(await signed(invalid))).rejects.toMatchObject({ status: 401 })
    }
  })

  it("no acepta una identidad de máquina en lugar de personal", async () => {
    await expect(verify(await signed({ sub: "automation@clients" }))).rejects.toMatchObject({ status: 401 })
  })

  it("solo devuelve el rol vinculado y activo en Neon, sin usar correo o rol del token", async () => {
    const db = { query: vi.fn().mockResolvedValue({ rows: [{ staff_id: "internal-staff", role: "receptionist" }] }) }
    const authorize = createStaffAuthorizer(settings, "internal-clinic", () => verify)
    const req = { headers: { authorization: `Bearer ${await signed({ claims: { role: "admin", email: "fixture@example.test" } })}` } }
    await expect(authorize(req, db)).resolves.toEqual({ staff_id: "internal-staff", role: "receptionist" })
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining("m.active"), ["internal-clinic", config.issuer, "auth0|staff-test"])
    db.query.mockResolvedValue({ rows: [] })
    await expect(authorize(req, db)).rejects.toMatchObject({ status: 403 })
  })

  it("no consulta Neon para una sesión sin token ni vuelve al proveedor anterior si falta configuración", async () => {
    const db = { query: vi.fn() }
    const authorize = createStaffAuthorizer({ VITE_AUTH0_DOMAIN: settings.VITE_AUTH0_DOMAIN }, "internal-clinic")
    await expect(authorize({ headers: {} }, db)).rejects.toMatchObject({ status: 401 })
    await expect(authorize({ headers: { authorization: "Bearer opaque" } }, db)).rejects.toMatchObject({ status: 503 })
    expect(db.query).not.toHaveBeenCalled()
  })
})
