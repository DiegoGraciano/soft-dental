import { agendaRequest } from "../appointments/neon-api"
import { getStaffAccessToken, usesAuth0 } from "../../auth/provider"

export const neonClinical = usesAuth0 || import.meta.env.VITE_USE_NEON_CLINICAL === "true"

export async function neonClinicalRequest<T>(route: string, data?: object, signal?: AbortSignal) {
  return agendaRequest<T>(route, { data, token: await getStaffAccessToken(), signal })
}
