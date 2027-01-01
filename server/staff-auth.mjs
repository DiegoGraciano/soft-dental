import { createRemoteJWKSet, jwtVerify } from "jose"

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

function auth0Config(env) {
  const domain = env.VITE_AUTH0_DOMAIN?.trim()
  const clientId = env.VITE_AUTH0_CLIENT_ID?.trim()
  const audience = env.VITE_AUTH0_AUDIENCE?.trim()
  if (!domain && !clientId && !audience) return null
  if (!domain || !clientId || !audience) fail(503, "La configuración de Auth0 está incompleta.")
  if (clientId === audience) fail(503, "Usa el Identifier de la API de Auth0, no el Client ID, como audiencia.")
  const host = domain.replace(/^https:\/\//i, "").replace(/\/$/, "").toLowerCase()
  if (!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(host)) fail(503, "El dominio de Auth0 no es válido.")
  return { issuer: `https://${host}/`, clientId, audience }
}

/**
 * Uses jose's standard signature/claim verification. Only configured issuer keys
 * are fetched; token headers/claims never determine where to fetch keys.
 */
export function makeAuth0Verifier(config, keyResolver = createRemoteJWKSet(new URL(".well-known/jwks.json", config.issuer), {
  timeoutDuration: 4000,
  cooldownDuration: 30000,
})) {
  return async token => {
    try {
      const { payload } = await jwtVerify(token, keyResolver, {
        issuer: config.issuer,
        audience: config.audience,
        algorithms: ["RS256"],
        requiredClaims: ["exp", "sub", "iat"],
        clockTolerance: 5,
      })
      const appClaims = [payload.azp, payload.client_id].filter(value => value !== undefined)
      if (!appClaims.length || appClaims.some(value => value !== config.clientId) ||
        typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 255 ||
        /@clients$/.test(payload.sub)) fail(401, "La sesión no pertenece a una cuenta del panel.")
      return payload.sub
    } catch (error) {
      if (error.status === 401) throw error
      if (error.code === "ERR_JWKS_TIMEOUT" || error instanceof TypeError) {
        fail(503, "No se pudo verificar el acceso con Auth0. Inténtalo de nuevo.")
      }
      fail(401, "La sesión de Auth0 no es válida o venció. Inicia sesión nuevamente.")
    }
  }
}

export function createStaffAuthorizer(env, clinicId, createVerifier = makeAuth0Verifier) {
  let oidc
  return async (req, db) => {
    const authorization = req.headers.authorization
    const token = typeof authorization === "string" ? /^Bearer ([^\s,]{1,12000})$/i.exec(authorization)?.[1] : undefined
    if (!token) fail(401, "Inicia sesión en el panel.")
    const config = auth0Config(env)
    let rows
    if (config) {
      oidc ??= createVerifier(config)
      const subject = await oidc(token)
      ;({ rows } = await db.query(`
        select m.staff_id, m.role from soft_dental.clinic_members m
        join soft_dental.staff_identities i on i.staff_id=m.staff_id
        where m.clinic_id=$1 and m.active and i.issuer=$2 and i.subject=$3`,
      [clinicId, config.issuer, subject]))
    } else {
      const base = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").replace(/\/$/, "")
      const apiKey = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY
      if (!base || !apiKey) fail(503, "El servidor no tiene un proveedor de inicio de sesión configurado.")
      const response = await fetch(`${base}/auth/v1/user`, {
        headers: { authorization: `Bearer ${token}`, apikey: apiKey },
        signal: AbortSignal.timeout(5000),
      })
      if (!response.ok) fail(response.status >= 500 ? 503 : 401, "No se pudo verificar tu sesión.")
      const user = await response.json()
      if (typeof user.id !== "string" || !user.id) fail(401, "Sesión inválida.")
      ;({ rows } = await db.query(`
        select m.staff_id, m.role from soft_dental.clinic_members m
        join soft_dental.staff s on s.id=m.staff_id
        where m.clinic_id=$1 and m.active and s.auth_issuer=$2 and s.auth_subject=$3`,
      [clinicId, `${base}/auth/v1`, user.id]))
    }
    if (!rows[0]) fail(403, "Tu cuenta todavía no está vinculada a un rol activo de Soft-Dental en Neon.")
    return rows[0]
  }
}
