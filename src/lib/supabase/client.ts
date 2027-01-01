import { createClient } from "@supabase/supabase-js"

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

function buildLegacyClient(url: string, key: string) {
  return createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  })
}

let client: ReturnType<typeof buildLegacyClient> | undefined

function getLegacyClient() {
  if (!supabaseUrl || !supabasePublishableKey) {
    throw new Error("La conexión anterior de Supabase no está configurada.")
  }
  return client ??= buildLegacyClient(supabaseUrl, supabasePublishableKey)
}

// Legacy modules can be loaded by the panel without opening a Supabase session.
export const supabase = new Proxy({} as ReturnType<typeof buildLegacyClient>, {
  get(_target, key) {
    const instance = getLegacyClient()
    const member = Reflect.get(instance, key)
    return typeof member === "function" ? member.bind(instance) : member
  },
})

export const AXIAL_CLINIC_ID = "00000000-0000-0000-0000-000000000001"
