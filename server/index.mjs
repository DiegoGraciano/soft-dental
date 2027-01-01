import { createServer } from "node:http"
import { createAgendaApi } from "./agenda.mjs"

const api = createAgendaApi()
const port = Number(process.env.PORT || 3000)
createServer((req, res) => {
  void api(req, res, () => res.writeHead(404).end())
}).listen(port, "0.0.0.0")
