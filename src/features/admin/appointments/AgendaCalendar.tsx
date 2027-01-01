import { useEffect, useMemo, useState } from "react"
import { ArrowLeft, ArrowRight, Bell, CalendarDays, Check, Clock3, Plus } from "lucide-react"
import {
  addDays, calendarGrid, changeMonth, clinicTime, dateAt, dayState, demoAppointments, demoSlots,
  localDay, zone, type CalendarData, type CalendarAppointment,
} from "./calendar"
import { agendaRequest } from "./neon-api"
import { appointmentTransitionNeedsReason, getAllowedAppointmentTransitions } from "./model"
import type { AppointmentDatabaseStatus } from "../shared/model"

const dayLabel = new Intl.DateTimeFormat("es-MX", { dateStyle: "full", timeZone: "UTC" })
const monthLabel = new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" })
const todayLabel = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "UTC" })
const states = {
  free: { label: "Con espacios", dot: "bg-emerald-700", cell: "bg-emerald-50 text-emerald-950" },
  full: { label: "Completo", dot: "bg-amber-700", cell: "bg-amber-50 text-amber-950" },
  closed: { label: "Cerrado", dot: "bg-slate-500", cell: "bg-slate-100 text-slate-700" },
  unavailable: { label: "Sin turnos", dot: "bg-slate-500", cell: "bg-slate-100 text-slate-700" },
  past: { label: "Pasado", dot: "bg-slate-500", cell: "bg-white text-slate-700" },
}
const statuses: Record<string, string> = {
  pending: "Por confirmar", confirmed: "Confirmada", waiting: "En espera",
  in_progress: "En consulta", completed: "Atendida", cancelled: "Cancelada", no_show: "No asistió",
}
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2457F5]"
const outline = `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-[#183247] hover:bg-slate-50 ${focus}`
const primary = `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#2457F5] px-4 text-sm font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-600 ${focus}`
const field = `min-h-11 min-w-0 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm ${focus}`
const emptyData: CalendarData = { appointments: [], slots: [], weekdays: [], canRemind: false }

export default function AgendaCalendar({
  demo = false,
  getToken,
  onExit,
  patientDirectory = false,
  onOpenRecord,
}: {
  demo?: boolean
  getToken?: () => Promise<string | undefined>
  onExit?: () => void
  patientDirectory?: boolean
  onOpenRecord?: (item: CalendarAppointment) => void
}) {
  const today = localDay()
  const [selected, setSelected] = useState(today)
  const [month, setMonth] = useState(today)
  const [sample, setSample] = useState(() => demoAppointments(today))
  const [live, setLive] = useState<{ month: string; data: CalendarData }>()
  const [error, setError] = useState("")
  const [feedback, setFeedback] = useState("")
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const [creating, setCreating] = useState(false)
  const [moving, setMoving] = useState<CalendarAppointment>()
  const [cancelling, setCancelling] = useState<{ id: string; status: "cancelled" | "no_show" }>()
  const [patientSearch, setPatientSearch] = useState("")
  const [patientId, setPatientId] = useState("")
  const [patientMatches, setPatientMatches] = useState<{ id: string; full_name: string; record_number: string }[]>([])
  const [patientSearchNote, setPatientSearchNote] = useState("")
  const days = useMemo(() => calendarGrid(month), [month])
  const data: CalendarData = demo
    ? { appointments: sample, slots: demoSlots(days, sample), weekdays: [1, 2, 3, 4, 5, 6], canRemind: true }
    : live?.month === month ? live.data : emptyData
  const loading = !demo && live?.month !== month && !error
  const rows = data.appointments.filter(item => item.day === selected).sort((a, b) => a.start.localeCompare(b.start))
  const open = data.slots.filter(slot => slot.day === selected && slot.free)
  const monthRows = data.appointments.filter(item => item.day.slice(0, 7) === month.slice(0, 7))

  useEffect(() => {
    if (demo) return
    const controller = new AbortController()
    void (async () => {
      try {
        const token = await getToken?.()
        const result = await agendaRequest<CalendarData>(`agenda?from=${days[0]}&to=${days[41]}`, { token, signal: controller.signal })
        if (!controller.signal.aborted) {
          setLive({ month, data: result })
          setError("")
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "No se pudo cargar la agenda.")
      }
    })()
    return () => controller.abort()
  }, [days, demo, getToken, month, revision])

  useEffect(() => {
    if (!creating || !patientDirectory || patientSearch.trim().length < 2) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const result = await agendaRequest<{ rows: typeof patientMatches }>(`patients?${new URLSearchParams({ q: patientSearch, size: "12" })}`,
          { token: await getToken?.(), signal: controller.signal })
        if (!controller.signal.aborted) {
          setPatientMatches(result.rows)
          setPatientSearchNote(result.rows.length ? "" : "No se encontraron pacientes.")
        }
      } catch (cause) {
        if (!controller.signal.aborted) setPatientSearchNote(cause instanceof Error ? cause.message : "No se pudo buscar.")
      }
    }, 250)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [creating, getToken, patientDirectory, patientSearch])

  function select(day: string) {
    setSelected(day)
    if (month.slice(0, 7) !== day.slice(0, 7)) {
      setError("")
      setMonth(day)
    }
    setCreating(false)
    setCancelling(undefined)
    setPatientId("")
    setPatientSearch("")
    setPatientMatches([])
    setPatientSearchNote("")
    setFeedback("")
  }

  async function remind(item: CalendarAppointment) {
    setBusy(true)
    setFeedback("")
    try {
      if (demo) {
        setSample(previous => previous.map(row => row.id === item.id ? { ...row, reminded: true } : row))
        setFeedback(`Recordatorio simulado para ${item.name}. No se envió correo.`)
      } else {
        await agendaRequest("agenda/reminder", { token: await getToken?.(), data: { id: item.id } })
        setRevision(value => value + 1)
        setFeedback("El proveedor aceptó el correo de recordatorio.")
      }
    } catch (cause) {
      setFeedback(cause instanceof Error ? cause.message : "No se pudo enviar el recordatorio.")
    } finally {
      setBusy(false)
    }
  }

  async function changeStatus(item: CalendarAppointment, next: AppointmentDatabaseStatus, reason?: string) {
    setBusy(true)
    setFeedback("")
    try {
      if (demo) setSample(previous => previous.map(row => row.id === item.id ? { ...row, status: next } : row))
      else {
        await agendaRequest("agenda/status", { token: await getToken?.(), data: { id: item.id, current: item.status, next, reason } })
        setRevision(value => value + 1)
      }
      setCancelling(undefined)
      setFeedback(`Estado actualizado: ${statuses[next]}.`)
    } catch (cause) {
      setFeedback(cause instanceof Error ? cause.message : "No se pudo actualizar la cita.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen bg-[#F4F7F9] text-[#183247]">
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 lg:py-9">
        <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="mb-2 flex items-center gap-2 text-sm font-extrabold text-[#2447AE]">
              <CalendarDays size={18} aria-hidden="true" /> SOFT-DENTAL · CONSULTORIO
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Agenda de citas</h1>
            <p className="mt-2 text-sm text-[#455C6F]">Consulta la disponibilidad, organiza tus citas y recuerda a tus pacientes.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {demo && <a className={outline} href="?vista=editor-demo">Probar editor del sitio</a>}
            {onExit && <button className={outline} onClick={onExit}><ArrowLeft size={17} aria-hidden="true" /> Volver al sitio</button>}
          </div>
        </header>
        {demo && <p className="mb-5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-[#24407D]"><strong>Modo demostración.</strong> Los pacientes son ficticios. Las citas y los recordatorios solo se simulan en esta sesión.</p>}
        {error && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">{error}<button className={outline} onClick={() => setRevision(value => value + 1)}>Reintentar</button></div>}
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          {[["Citas del mes", `${monthRows.length}`], ["Citas del día", `${rows.length}`], ["Zona horaria", zone]].map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-2xl border border-slate-200 bg-white px-4 py-3">
              <p className="text-sm font-semibold text-[#455C6F]">{label}</p>
              <p className="mt-1 break-words text-lg font-extrabold">{loading || error ? (label === "Zona horaria" ? zone : "—") : value}</p>
            </div>
          ))}
        </div>
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <section aria-labelledby="calendar-title" aria-busy={loading} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 id="calendar-title" className="text-xl font-extrabold capitalize">{monthLabel.format(dateAt(month))}</h2>
              <div className="flex gap-1">
                <button aria-label="Mes anterior" className={`${outline} w-11 px-0`} onClick={() => select(changeMonth(month, -1))}><ArrowLeft size={18} aria-hidden="true" /></button>
                <button className={outline} onClick={() => select(today)}>Hoy</button>
                <button aria-label="Mes siguiente" className={`${outline} w-11 px-0`} onClick={() => select(changeMonth(month, 1))}><ArrowRight size={18} aria-hidden="true" /></button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map(day => <p key={day} className="py-1 text-center text-sm font-bold text-[#455C6F]">{day}</p>)}
              {days.map(day => {
                const inMonth = day.slice(0, 7) === month.slice(0, 7)
                const state = states[dayState(day, today, data.slots, data.weekdays)]
                const count = data.appointments.filter(item => item.day === day).length
                return (
                  <button key={day} type="button" aria-pressed={day === selected} aria-current={day === today ? "date" : undefined}
                    aria-label={`${dayLabel.format(dateAt(day))}${loading || error ? "" : `, ${state.label}, ${count} citas`}`}
                    onClick={() => select(day)}
                    className={`relative flex min-h-11 min-w-0 flex-col items-center justify-center rounded-lg border px-0.5 py-1 text-sm font-extrabold sm:min-h-16 ${focus} ${day === selected ? "border-[#2457F5] ring-1 ring-[#2457F5]" : "border-transparent"} ${inMonth && !loading && !error ? state.cell : "bg-white text-slate-600"}`}>
                    {Number(day.slice(-2))}
                    {inMonth && !loading && !error && <span className="flex items-center gap-1"><span aria-hidden="true" className={`size-1.5 rounded-full ${state.dot}`} />{count > 0 && <span className="text-xs">{count}</span>}</span>}
                  </button>
                )
              })}
            </div>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-slate-200 pt-4 text-sm">
              {([states.free, states.full, states.closed, states.past]).map(state => <span key={state.label} className="flex items-center gap-2"><span className={`size-2.5 rounded-full ${state.dot}`} aria-hidden="true" />{state.label}</span>)}
            </div>
          </section>
          <section aria-labelledby="selected-title" className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <p className="text-sm font-extrabold uppercase text-[#2447AE]">Agenda del día</p>
            <h2 id="selected-title" className="mt-1 text-xl font-extrabold capitalize">{dayLabel.format(dateAt(selected))}</h2>
            {!loading && !error && <p className="mt-1 text-sm text-[#455C6F]">{rows.length} {rows.length === 1 ? "cita" : "citas"} · {open.length} {open.length === 1 ? "opción de horario" : "opciones de horario"}</p>}
            {open.length > 0 && <button className={`${primary} mt-4`} onClick={() => setCreating(value => !value)} aria-expanded={creating}><Plus size={17} aria-hidden="true" /> {creating ? "Cerrar formulario" : "Nueva cita"}</button>}
            {creating && <form className="mt-4 grid gap-3 rounded-xl border border-slate-200 p-3" onSubmit={async event => {
              event.preventDefault()
              const form = new FormData(event.currentTarget)
              const name = String(form.get("name") || "").trim(), email = String(form.get("email") || ""), start = String(form.get("start") || "")
              if ((!patientId && name.length < 2) || !open.some(slot => slot.start === start)) return
              setBusy(true)
              try {
                if (demo) setSample(previous => [...previous, { id: crypto.randomUUID(), day: selected, start, name, status: "confirmed", hasEmail: Boolean(email), reminded: false }])
                else {
                  await agendaRequest("agenda", { token: await getToken?.(), data: { day: selected, start, name, email, patientId } })
                  setRevision(value => value + 1)
                }
                setCreating(false)
                setPatientSearch("")
                setPatientId("")
                setPatientMatches([])
                setFeedback(demo ? "Cita de demostración agregada." : "Cita guardada en Neon.")
              } catch (cause) {
                setFeedback(cause instanceof Error ? cause.message : "No se pudo crear la cita.")
              } finally { setBusy(false) }
            }}>
              {patientDirectory && <div className="grid gap-2">
                <label className="grid gap-1 text-sm font-bold">Buscar en el directorio (opcional)<input className={field} value={patientSearch} onChange={event => {
                  setPatientSearch(event.target.value); setPatientId(""); setPatientMatches([]); setPatientSearchNote("")
                }} /></label>
                {patientMatches.length > 0 && <label className="grid gap-1 text-sm font-bold">Paciente del directorio<select className={field} value={patientId} onChange={event => setPatientId(event.target.value)}>
                  <option value="">Sin vincular</option>
                  {patientMatches.map(match => <option key={match.id} value={match.id}>{match.full_name} · expediente {match.record_number}</option>)}
                </select></label>}
                <p role="status" className="text-sm">{patientSearchNote}</p>
              </div>}
              {!patientId && <label className="grid gap-1 text-sm font-bold">Nombre del paciente<input name="name" required minLength={2} maxLength={120} className={field} /></label>}
              <label className="grid gap-1 text-sm font-bold">Correo para recordatorio (opcional)<input name="email" type="email" maxLength={320} className={field} /></label>
              <label className="grid gap-1 text-sm font-bold">Horario<select name="start" className={field}>{open.map(slot => <option key={slot.start} value={slot.start}>{clinicTime(slot.start)}</option>)}</select></label>
              <button className={primary} disabled={busy}>Guardar cita</button>
            </form>}
            <p className="mt-3 text-sm font-semibold text-[#24407D]" role="status">{feedback}</p>
            {loading ? <p className="mt-4 text-sm">Consultando citas en Neon…</p> : !error && rows.length === 0 ? <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-[#455C6F]">No hay citas registradas para este día.</p> : null}
            {!error && <ul className="mt-3 space-y-2">
              {rows.map(item => {
                const actions = getAllowedAppointmentTransitions(item.status as AppointmentDatabaseStatus, demo ? "doctor" : data.role ?? "receptionist", item.start)
                const actionNames: Partial<Record<AppointmentDatabaseStatus, string>> = {
                  confirmed: "Confirmar cita", waiting: "Marcar en espera", in_progress: "Iniciar consulta",
                  completed: "Marcar atendida", cancelled: "Cancelar cita", no_show: "Registrar inasistencia",
                }
                return (
                <li key={item.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0"><p className="break-words text-sm font-extrabold">{item.name}</p><p className="mt-1 flex items-center gap-1 text-sm text-[#455C6F]"><Clock3 size={15} aria-hidden="true" />{clinicTime(item.start)}</p></div>
                    <span className="rounded-full bg-blue-50 px-2 py-1 text-xs font-bold text-[#24407D]">{statuses[item.status] || item.status}</span>
                  </div>
                  {item.patientId && onOpenRecord && <button className={`${outline} mt-2`} onClick={() => onOpenRecord(item)}>Ver expediente</button>}
                  {actions.length > 0 && <div className="mt-2 flex flex-wrap gap-2">
                    {actions.map(action => <button key={action} className={outline} disabled={busy}
                      aria-expanded={appointmentTransitionNeedsReason(action) ? cancelling?.id === item.id && cancelling?.status === action : undefined}
                      onClick={() => {
                        if (action === "cancelled" || action === "no_show") {
                          setCancelling(cancelling?.id === item.id && cancelling?.status === action ? undefined : { id: item.id, status: action })
                        } else void changeStatus(item, action)
                      }}>{actionNames[action]}</button>)}
                  </div>}
                  {cancelling?.id === item.id && <form className="mt-2 grid gap-2" onSubmit={event => {
                    event.preventDefault()
                    const reason = String(new FormData(event.currentTarget).get("reason") || "").trim()
                    if (reason.length >= 3) void changeStatus(item, cancelling.status, reason)
                  }}>
                    <label className="grid gap-1 text-sm font-bold">{cancelling.status === "cancelled" ? "Motivo de cancelación" : "Motivo de inasistencia"}<input name="reason" required minLength={3} maxLength={300} className={field} /></label>
                    <button className={primary} disabled={busy}>Guardar motivo</button>
                  </form>}
                  {item.reminded ? <div className="mt-2 flex flex-wrap items-center gap-2"><span className="flex items-center gap-1 text-sm font-bold text-emerald-800"><Check size={16} aria-hidden="true" />{demo ? "Recordatorio simulado" : "Correo aceptado"}</span>{demo && <button onClick={() => setMoving(item)} className={outline}>Simular reprogramación</button>}</div>
                  : selected === today && ["confirmed", "pending", "waiting"].includes(item.status) && (item.hasEmail && data.canRemind
                    ? <button className={`${outline} mt-2`} disabled={busy} onClick={() => void remind(item)}><Bell size={16} aria-hidden="true" /> Recordar al paciente</button>
                    : <p className="mt-2 text-sm text-[#455C6F]">{item.hasEmail ? "Correo aún no configurado." : "La cita no tiene correo."}</p>)}
                </li>
                )
              })}
            </ul>}
            {moving && demo && <form className="mt-4 grid gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3" onSubmit={event => {
              event.preventDefault()
              const choices = demoSlots(Array.from({ length: 14 }, (_, i) => addDays(today, i + 1)), sample).filter(slot => slot.free)
              const slot = choices.find(choice => choice.start === new FormData(event.currentTarget).get("slot"))
              if (!slot) return
              setSample(previous => previous.map(row => row.id === moving.id ? { ...row, day: slot.day, start: slot.start, reminded: false } : row))
              select(slot.day)
              setMoving(undefined)
              setFeedback("Reprogramación simulada: la cita se movió al nuevo día.")
            }}>
              <label className="grid gap-1 text-sm font-bold">Nuevo horario para {moving.name}<select name="slot" className={field}>{demoSlots(Array.from({ length: 14 }, (_, i) => addDays(today, i + 1)), sample).filter(slot => slot.free).map(slot => <option key={slot.start} value={slot.start}>{todayLabel.format(dateAt(slot.day))} · {clinicTime(slot.start)}</option>)}</select></label>
              <div className="flex flex-wrap gap-2"><button className={primary}>Confirmar cambio</button><button type="button" className={outline} onClick={() => setMoving(undefined)}>Cancelar</button></div>
            </form>}
          </section>
        </div>
      </div>
    </main>
  )
}
