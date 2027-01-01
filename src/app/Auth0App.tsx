import { lazy, Suspense, useEffect, useState } from "react"
import { agendaRequest, AgendaApiError } from "../features/admin/appointments/neon-api"
import { getAuth0AccessToken, restoreAuth0Session, signInWithAuth0, signOutOfAuth0 } from "../features/auth/auth0"
import type { ClinicRole } from "../features/admin/shared/model"

const AdminDashboard = lazy(() => import("../features/admin/AdminDashboard"))
const Landing = lazy(() => import("../features/landing/Landing"))

type Access = { role: ClinicRole; clinicalEnabled: boolean }
type Connection = { status: "checking" | "guest" | "blocked" | "ready"; access?: Access; message?: string }

function Loading() {
  return <p role="status" className="grid min-h-screen place-items-center p-6 text-sm font-bold text-[#183247]">Comprobando el acceso a Soft-Dental…</p>
}

export default function Auth0App() {
  const [connection, setConnection] = useState<Connection>({ status: "checking" })
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      let authenticated = false
      try {
        authenticated = await restoreAuth0Session()
        if (controller.signal.aborted) return
        if (!authenticated) {
          setConnection({ status: "guest" })
          return
        }
        const token = await getAuth0AccessToken()
        if (controller.signal.aborted) return
        const access = await agendaRequest<Access>("staff/access", { token, signal: controller.signal })
        if (!controller.signal.aborted) setConnection({ status: "ready", access })
      } catch (cause) {
        if (controller.signal.aborted) return
        setConnection({
          status: authenticated ? "blocked" : "guest",
          message: cause instanceof AgendaApiError ? cause.message : "No se pudo iniciar sesión. Revisa la configuración de Auth0 e inténtalo de nuevo.",
        })
      }
    })()
    return () => controller.abort()
  }, [retry])

  async function login() {
    setBusy(true)
    try {
      await signInWithAuth0()
    } catch {
      setConnection({ status: "guest", message: "No se pudo abrir el acceso de Auth0. Revisa la aplicación y las URLs permitidas." })
      setBusy(false)
    }
  }

  async function logout() {
    setBusy(true)
    try {
      await signOutOfAuth0()
    } catch {
      setConnection({ status: "guest", message: "Se cerró el panel. Si Auth0 sigue activo, cierra la sesión allí antes de compartir este equipo." })
      setBusy(false)
    }
  }

  if (connection.status === "checking") return <Loading />
  if (connection.status === "ready") {
    return <Suspense fallback={<Loading />}>
      <AdminDashboard onLogout={() => void logout()} initialAccess={connection.access} />
    </Suspense>
  }

  return (
    <Suspense fallback={<Loading />}>
      {connection.message && (
        <section aria-label="Estado de acceso" className="border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
            <p role="alert">{connection.message}</p>
            {connection.status === "blocked" && <>
              <button type="button" disabled={busy} onClick={() => { setConnection({ status: "checking" }); setRetry(value => value + 1) }} className="min-h-11 rounded-lg border border-amber-800 px-3 font-bold focus-visible:outline-2 focus-visible:outline-[#2457F5]">Volver a verificar</button>
              <button type="button" disabled={busy} onClick={() => void logout()} className="min-h-11 rounded-lg border border-amber-800 px-3 font-bold focus-visible:outline-2 focus-visible:outline-[#2457F5]">Cerrar sesión de Auth0</button>
            </>}
          </div>
        </section>
      )}
      <Landing onExternalLogin={() => void login()} externalLoginBusy={busy} />
      <a href="?vista=agenda-demo" className="fixed bottom-5 left-5 z-40 inline-flex min-h-11 items-center rounded-full border border-blue-200 bg-white px-4 text-sm font-extrabold text-[#2447AE] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2457F5]">Ver agenda de demostración</a>
    </Suspense>
  )
}
