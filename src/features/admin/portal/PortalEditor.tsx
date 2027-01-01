import { useEffect, useState } from "react"
import { ArrowLeft, CalendarDays, Globe, Image, Plus, Save, Stethoscope } from "lucide-react"
import { agendaRequest } from "../appointments/neon-api"
import { defaultContent, dayNames, groups, initialServices, parseMinute, showMinute, type Portal, type PublicContent, type Service } from "./model"

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2457F5]"
const button = `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-[#183247] hover:bg-slate-50 ${focus}`
const primary = `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#2457F5] px-4 text-sm font-bold text-white hover:bg-blue-800 disabled:bg-slate-600 ${focus}`
const field = `min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm ${focus}`
const tabs = [
  { id: "site", label: "Contenido y contacto", icon: Globe },
  { id: "hours", label: "Horarios y cierres", icon: CalendarDays },
  { id: "catalog", label: "Tratamientos", icon: Stethoscope },
] as const
const fields = [
  ["clinicName", "Nombre de la clínica", 120, true], ["welcome", "Saludo de portada", 60, false],
  ["tagline", "Texto de portada", 320, false], ["phone", "Teléfono público", 30, false],
  ["email", "Correo público", 320, false], ["address", "Dirección", 250, false],
  ["mapUrl", "URL para insertar el mapa", 1200, false], ["hoursTitle", "Título de horarios", 100, true],
  ["footer", "Texto del pie de página", 160, false],
] as const
const empty: Portal = { revision: 0, publishedAt: null, content: defaultContent, hours: [], closures: [], services: [] }
const sample: Portal = { ...empty, services: initialServices, hours: [1, 2, 3, 4, 5].map(day => ({ day, opens: 540, closes: 1020 })) }

function normalize(data: Portal): Portal {
  return { ...data, content: { ...defaultContent, ...data.content, sections: { ...defaultContent.sections, ...data.content.sections } } }
}

export default function PortalEditor({ demo = false, getToken, onExit }: {
  demo?: boolean
  getToken?: () => Promise<string | undefined>
  onExit?: () => void
}) {
  const [data, setData] = useState<Portal | null>(demo ? sample : null)
  const [tab, setTab] = useState<typeof tabs[number]["id"]>("site")
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const [revision, refresh] = useState(0)
  const [closingDate, setClosingDate] = useState("")
  const [dirty, setDirty] = useState(false)
  const [expandedService, setExpandedService] = useState<number | null>(null)
  useEffect(() => {
    if (demo) return
    const controller = new AbortController()
    void (async () => {
      try {
        const token = await getToken?.()
        const portal = await agendaRequest<Portal>("portal", { token, signal: controller.signal })
        if (!controller.signal.aborted) {
          setData(normalize(portal))
          setDirty(false)
          setError("")
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "No se pudo cargar el editor.")
      }
    })()
    return () => controller.abort()
  }, [demo, getToken, revision])

  const patch = (update: (portal: Portal) => Portal) => {
    setData(current => current ? update(current) : current)
    setDirty(true)
    setNotice("")
  }
  const setContent = (update: Partial<PublicContent>) => patch(portal => ({ ...portal, content: { ...portal.content, ...update } }))
  const patchService = (i: number, update: Partial<Service>) => patch(portal => ({
    ...portal, services: portal.services.map((service, j) => i === j ? { ...service, ...update } : service),
  }))

  async function publish() {
    if (!data) return
    setError("")
    setNotice("")
    if (data.content.clinicName.trim().length < 2 || data.content.hoursTitle.trim().length < 2 ||
      data.content.photos.some(photo => !photo.url.trim() || photo.alt.trim().length < 2) ||
      data.services.some(service => service.name.trim().length < 2 || !Number.isFinite(service.minPrice))) {
      setError("Completa el nombre, los títulos y las filas de fotos o tratamientos antes de publicar.")
      return
    }
    if (data.hours.some(a => !Number.isFinite(a.opens) || !Number.isFinite(a.closes) || a.opens >= a.closes ||
      data.hours.some(b => a !== b && a.day === b.day && a.opens < b.closes && a.closes > b.opens))) {
      setError("Revisa los horarios: la apertura debe ser anterior al cierre y los bloques no deben traslaparse.")
      return
    }
    if (data.content.bookingEnabled && (!data.hours.length || !data.services.some(service => service.active))) {
      setError("Para aceptar citas, configura un horario y deja visible al menos un tratamiento.")
      return
    }
    setSaving(true)
    try {
      const result = demo ? { ...data, publishedAt: new Date().toISOString() } : await agendaRequest<Portal>("portal", { token: await getToken?.(), data })
      setData(normalize(result))
      setDirty(false)
      setNotice(demo ? "Publicación simulada. No cambió el sitio real." : "Sitio publicado. El horario se actualizó también en la agenda.")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo publicar.")
    } finally { setSaving(false) }
  }

  return (
    <main className="mx-auto max-w-[1200px] space-y-5 px-4 py-6 text-[#183247] sm:px-7">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-extrabold text-[#2447AE]"><Globe size={17} aria-hidden="true" /> SOFT-DENTAL · ADMINISTRACIÓN</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight">Sitio público</h1>
          <p className="mt-2 max-w-2xl text-sm text-[#455C6F]">Edita lo que ven los pacientes y controla desde aquí cuándo pueden reservar.</p>
        </div>
        {onExit && <button type="button" className={button} onClick={onExit}><ArrowLeft size={16} aria-hidden="true" /> Volver a la agenda</button>}
      </header>
      {demo && <p className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-[#24407D]"><strong>Demostración:</strong> los cambios quedan en esta sesión; no se publican en el sitio real.</p>}
      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error}{!demo && <button className={button} onClick={() => {
        if (!dirty || window.confirm("¿Descartar los cambios sin publicar?")) refresh(value => value + 1)
      }}>Recargar editor</button>}</div>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-bold text-emerald-900">{notice}</p>}
      {!data && !error && <p role="status" className="text-sm">Cargando los datos de Neon…</p>}
      {data && <>
        <div className="flex flex-wrap gap-2" aria-label="Secciones del editor">
          {tabs.map(({ id, label, icon: Icon }) => <button key={id} className={tab === id ? primary : button} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={17} aria-hidden="true" /> {label}</button>)}
        </div>
        <form onSubmit={event => { event.preventDefault(); void publish() }}>
          <fieldset disabled={saving} className="min-w-0 space-y-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
            {tab === "site" && <>
              <h2 className="text-xl font-extrabold">Datos que ve el paciente</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {fields.map(([key, label, max, required]) => <label key={key} className="grid min-w-0 gap-1 text-sm font-bold">
                  {label}
                  <input className={field} maxLength={max} required={required} type={key === "email" ? "email" : key === "mapUrl" ? "url" : key === "phone" ? "tel" : "text"}
                    value={data.content[key]} onChange={event => setContent({ [key]: event.target.value })} />
                </label>)}
              </div>
              <label className="flex min-h-11 items-center gap-3 text-sm font-bold">
                <input className={`size-5 accent-[#2457F5] ${focus}`} type="checkbox" checked={data.content.bookingEnabled} onChange={event => setContent({ bookingEnabled: event.target.checked })} />
                Mostrar la opción de reservar en el sitio
              </label>
              <div className="space-y-3 border-t border-slate-200 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 font-extrabold"><Image size={18} aria-hidden="true" /> Fotos de portada</h3>
                  {data.content.photos.length < 4 && <button type="button" className={button} onClick={() => setContent({ photos: [...data.content.photos, { url: "", alt: "" }] })}><Plus size={15} aria-hidden="true" /> Añadir foto</button>}
                </div>
                <p className="text-sm text-[#455C6F]">Usa enlaces HTTPS de imágenes públicas. No agregues fotos clínicas ni datos de pacientes.</p>
                {data.content.photos.map((photo, i) => <div key={i} className="grid items-end gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_auto]">
                  <label className="grid min-w-0 gap-1 text-sm font-bold">URL foto {i + 1}<input className={field} type="url" required value={photo.url} onChange={event => setContent({ photos: data.content.photos.map((item, j) => j === i ? { ...item, url: event.target.value } : item) })} /></label>
                  <label className="grid min-w-0 gap-1 text-sm font-bold">Texto alternativo<input className={field} required value={photo.alt} onChange={event => setContent({ photos: data.content.photos.map((item, j) => j === i ? { ...item, alt: event.target.value } : item) })} /></label>
                  <button type="button" className={button} onClick={() => setContent({ photos: data.content.photos.filter((_, j) => i !== j) })} aria-label={`Quitar foto ${i + 1}`}>Quitar</button>
                </div>)}
              </div>
            </>}
            {tab === "hours" && <>
              <h2 className="text-xl font-extrabold">Horario de atención</h2>
              <p className="text-sm text-[#455C6F]">Agrega bloques de atención, por ejemplo antes y después de comer. Los días sin bloques aparecen cerrados. Los cambios no cancelan las citas ya registradas.</p>
              {dayNames.map((day, i) => <section key={day} className="space-y-2 border-b border-slate-200 pb-3">
                <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-extrabold">{day}</h3>
                  <button type="button" className={button} aria-label={`Agregar bloque el ${day}`} onClick={() => patch(portal => ({ ...portal, hours: [...portal.hours, { day: i + 1, opens: 540, closes: 780 }] }))}><Plus size={16} aria-hidden="true" /> Agregar bloque</button>
                </div>
                {data.hours.map((row, j) => row.day === i + 1 && <div key={j} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <label className="grid gap-1 text-sm font-semibold">Apertura<input className={field} required type="time" value={showMinute(row.opens)} onChange={event => patch(portal => ({ ...portal, hours: portal.hours.map((item, k) => k === j ? { ...item, opens: parseMinute(event.target.value) } : item) }))} /></label>
                  <label className="grid gap-1 text-sm font-semibold">Cierre<input className={field} required type="time" value={showMinute(Math.min(1439, row.closes))} onChange={event => patch(portal => ({ ...portal, hours: portal.hours.map((item, k) => k === j ? { ...item, closes: parseMinute(event.target.value) } : item) }))} /></label>
                  <button type="button" className={button} onClick={() => patch(portal => ({ ...portal, hours: portal.hours.filter((_, k) => k !== j) }))}>Quitar bloque</button>
                </div>)}
              </section>)}
              <h3 className="font-extrabold">Cierres de día completo</h3>
              <div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-sm font-bold">Fecha del cierre<input type="date" className={field} value={closingDate} onChange={event => setClosingDate(event.target.value)} /></label>
                <button type="button" className={`${button} disabled:cursor-not-allowed disabled:text-slate-600`} disabled={!closingDate || data.closures.includes(closingDate)} onClick={() => {
                  patch(portal => ({ ...portal, closures: [...portal.closures, closingDate].sort() }))
                  setClosingDate("")
                }}>Agregar cierre</button>
              </div>
              {data.closures.map(day => <div className="flex flex-wrap items-center gap-3 text-sm" key={day}><span>{day}</span><button type="button" className={button} onClick={() => patch(portal => ({ ...portal, closures: portal.closures.filter(date => date !== day) }))}>Quitar cierre</button></div>)}
            </>}
            {tab === "catalog" && <>
              <h2 className="text-xl font-extrabold">Tratamientos y precios públicos</h2>
              <div className="grid gap-3 sm:grid-cols-3">{groups.map(group => <div key={group} className="grid gap-2 rounded-xl bg-slate-50 p-3">
                <label className="grid gap-1 text-sm font-bold">Título de la sección<input className={field} required value={data.content.sections[group].title} onChange={event => setContent({ sections: { ...data.content.sections, [group]: { ...data.content.sections[group], title: event.target.value } } })} /></label>
                <label className="grid gap-1 text-sm font-bold">Descripción<textarea className={field} maxLength={400} value={data.content.sections[group].description} onChange={event => setContent({ sections: { ...data.content.sections, [group]: { ...data.content.sections[group], description: event.target.value } } })} /></label>
              </div>)}</div>
              <div className="flex flex-wrap gap-2">
                {!data.services.length && <button type="button" className={button} onClick={() => patch(portal => ({ ...portal, services: initialServices }))}>Cargar catálogo inicial</button>}
                <button type="button" className={button} onClick={() => {
                  setExpandedService(data.services.length)
                  patch(portal => ({ ...portal, services: [...portal.services, { name: "", description: "", category: "health", minPrice: 0, maxPrice: null, duration: 60, active: true }] }))
                }}><Plus size={16} aria-hidden="true" /> Nuevo tratamiento</button>
              </div>
              {data.services.map((item, i) => <div key={item.id ?? i} className="rounded-xl border border-slate-200 p-3">
                <button type="button" className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-2 text-left text-sm font-bold ${focus}`} aria-expanded={expandedService === i} onClick={() => setExpandedService(expandedService === i ? null : i)}>
                  <span>{item.name || "Nuevo tratamiento"}</span><span className="text-[#455C6F]">{item.active ? "Visible" : "Oculto"} · ${item.minPrice.toLocaleString("es-MX")}</span>
                </button>
                {expandedService === i && <div className="grid gap-3 pt-2 sm:grid-cols-2">
                  <label className="grid gap-1 text-sm font-bold">Nombre<input className={field} required value={item.name} onChange={event => patchService(i, { name: event.target.value })} /></label>
                  <label className="grid gap-1 text-sm font-bold">Sección<select className={field} value={item.category} onChange={event => patchService(i, { category: event.target.value as Service["category"] })}>{groups.map(group => <option key={group} value={group}>{data.content.sections[group].title}</option>)}</select></label>
                  <label className="grid gap-1 text-sm font-bold sm:col-span-2">Descripción<textarea className={field} maxLength={700} value={item.description} onChange={event => patchService(i, { description: event.target.value })} /></label>
                  <label className="grid gap-1 text-sm font-bold">Precio mínimo (MXN)<input className={field} type="number" min="0" step="0.01" required value={item.minPrice} onChange={event => patchService(i, { minPrice: Number(event.target.value) })} /></label>
                  <label className="grid gap-1 text-sm font-bold">Precio máximo (opcional)<input className={field} type="number" min={item.minPrice} step="0.01" value={item.maxPrice ?? ""} onChange={event => patchService(i, { maxPrice: event.target.value ? Number(event.target.value) : null })} /></label>
                  <label className="grid gap-1 text-sm font-bold">Duración en minutos<input className={field} type="number" min="5" max="480" required value={item.duration} onChange={event => patchService(i, { duration: Number(event.target.value) })} /></label>
                  <label className="flex min-h-11 items-center gap-2 text-sm font-bold"><input type="checkbox" className={`size-5 accent-[#2457F5] ${focus}`} checked={item.active} onChange={event => patchService(i, { active: event.target.checked })} /> Visible en el sitio</label>
                  {!item.id && <button type="button" className={button} onClick={() => {
                    setExpandedService(null)
                    patch(portal => ({ ...portal, services: portal.services.filter((_, j) => j !== i) }))
                  }}>Quitar tratamiento nuevo</button>}
                </div>}
              </div>)}
            </>}
          </fieldset>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-[#455C6F]">{dirty ? "Hay cambios sin publicar." : data.publishedAt ? "Sin cambios pendientes." : "El sitio aún no tiene una publicación de Neon."}</p>
            <button className={primary} disabled={saving || (!dirty && Boolean(data.publishedAt))}><Save size={17} aria-hidden="true" /> {saving ? "Publicando…" : demo ? "Probar publicación" : "Guardar y publicar"}</button>
          </div>
        </form>
      </>}
    </main>
  )
}
