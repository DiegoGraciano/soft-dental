import type { IncomingMessage, ServerResponse } from "node:http"

export function createAgendaApi(
  env?: Record<string, string | undefined>,
): (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void>
