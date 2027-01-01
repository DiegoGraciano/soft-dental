const domain = (import.meta.env.VITE_AUTH0_DOMAIN || "").trim()
const clientId = (import.meta.env.VITE_AUTH0_CLIENT_ID || "").trim()
const audience = (import.meta.env.VITE_AUTH0_AUDIENCE || "").trim()

export const usesAuth0 = Boolean(domain || clientId || audience)
export const auth0Settings = { domain, clientId, audience }

export async function getStaffAccessToken() {
  if (usesAuth0) {
    const { getAuth0AccessToken } = await import("./auth0")
    return getAuth0AccessToken()
  }
  const { supabase } = await import("../../lib/supabase/client")
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token
}
