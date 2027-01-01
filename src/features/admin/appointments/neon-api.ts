export class AgendaApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) {
    super(message)
    this.name = "AgendaApiError"
  }
}

export async function agendaRequest<T>(
  route: string,
  options: { data?: object; token?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const base = (import.meta.env.VITE_AGENDA_API_URL || "").replace(/\/$/, "")
  const response = await fetch(`${base}/api/${route}`, {
    method: options.data ? "POST" : "GET",
    headers: {
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.data ? { "Content-Type": "application/json" } : {}),
    },
    body: options.data ? JSON.stringify(options.data) : undefined,
    signal: options.signal,
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload) throw new AgendaApiError(payload?.error || "No se pudo conectar con la API de Neon.", response.status, payload?.code)
  return payload as T
}
