import { useEffect, useState } from "react"
import { agendaRequest } from "./neon-api"
import { clinicTime, type Slot } from "./calendar"

export default function Reschedule({ token }: { token: string }) {
  const [slots, setSlots] = useState<Slot[]>([])
  const [busy, setBusy] = useState(true)
  const [done, setDone] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    const controller = new AbortController()
    agendaRequest<{ slots: Slot[] }>("reschedule", { data: { token }, signal: controller.signal })
      .then(data => setSlots(data.slots))
      .catch((cause: Error) => { if (!controller.signal.aborted) setError(cause.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [token])
  return (
    <main className="mx-auto max-w-xl p-5 pt-12 text-[#183247]">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
        <p className="text-sm font-extrabold text-[#2447AE]">SOFT-DENTAL</p>
        <h1 className="mt-2 text-2xl font-extrabold">Reprogramar cita</h1>
        {done ? <p role="status" className="mt-4">Tu cita se cambió de horario.</p> : <>
          {busy && <p role="status" className="mt-4">Consultando con la clínica…</p>}
          {error && <p role="alert" className="mt-4 text-red-800">{error}</p>}
          {!busy && !error && slots.length === 0 && <p className="mt-4">No hay horarios disponibles. Contacta a la clínica para solicitar otro turno.</p>}
          {slots.length > 0 && <form className="mt-4 grid gap-4" onSubmit={async event => {
            event.preventDefault()
            const value = new FormData(event.currentTarget).get("slot")
            const slot = slots.find(option => option.start === value)
            if (!slot) return
            setBusy(true)
            setError("")
            try {
              await agendaRequest("reschedule", { data: { token, day: slot.day, start: slot.start } })
              setDone(true)
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "No se pudo cambiar la cita.")
            } finally { setBusy(false) }
          }}>
            <label className="grid gap-2 text-sm font-bold">Elige el nuevo horario (hora de la clínica)
              <select name="slot" className="min-h-11 rounded-lg border border-slate-300 px-3 focus-visible:outline-2 focus-visible:outline-[#2457F5]">
                {slots.map(slot => <option key={slot.start} value={slot.start}>{slot.day} · {clinicTime(slot.start)}</option>)}
              </select>
            </label>
            <button disabled={busy} className="min-h-11 rounded-lg bg-[#2457F5] px-4 text-sm font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2457F5] disabled:bg-slate-600">Confirmar cambio</button>
          </form>}
        </>}
      </section>
    </main>
  )
}
