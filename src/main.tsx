import React, { lazy, Suspense } from "react"
import ReactDOM from "react-dom/client"
import "./index.css"
import { usesAuth0 } from "./features/auth/provider"

const App = lazy(() => import("./app/App"))
const Auth0App = lazy(() => import("./app/Auth0App"))
const AgendaCalendar = lazy(() => import("./features/admin/appointments/AgendaCalendar"))
const Reschedule = lazy(() => import("./features/admin/appointments/Reschedule"))
const PortalEditor = lazy(() => import("./features/admin/portal/PortalEditor"))
const token = new URLSearchParams(window.location.hash.slice(1)).get("reprogramar")
const demo = new URLSearchParams(window.location.search).get("vista") === "agenda-demo"
const portalDemo = new URLSearchParams(window.location.search).get("vista") === "editor-demo"
const hasSupabase = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Suspense fallback={<p role="status" className="p-6 text-sm font-bold text-[#183247]">Cargando Soft-Dental…</p>}>
      {token ? <Reschedule token={token} /> : portalDemo
        ? <PortalEditor demo onExit={() => { window.location.search = "?vista=agenda-demo" }} />
        : demo || (!hasSupabase && !usesAuth0)
          ? <AgendaCalendar demo onExit={hasSupabase || usesAuth0 ? () => { window.location.search = "" } : undefined} />
          : usesAuth0 ? <Auth0App /> : <App />}
    </Suspense>
  </React.StrictMode>,
)
