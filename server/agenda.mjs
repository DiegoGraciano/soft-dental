import pg from "pg"
import { handlePortal, portalRoutes } from "./portal.mjs"
import { clinicalRoutes, handleClinical, handleClinicalAttachment } from "./clinical.mjs"
import { permitsTransition } from "./appointment-status.mjs"
import { createStaffAuthorizer } from "./staff-auth.mjs"

const { Pool } = pg
const clinicId = "00000000-0000-0000-0000-000000000001"
const dayPattern = /^\d{4}-\d{2}-\d{2}$/
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const slotsQuery = `
  select g.day::text as day, g.start_at as start,
    not exists (
      select 1 from soft_dental.appointments a
      where a.clinic_id=$1 and a.status not in ('cancelled','no_show')
        and a.starts_at < g.start_at + $4 * interval '1 minute' and a.ends_at > g.start_at
    ) and not closure.blocked as free, closure.blocked
  from soft_dental.open_slots($1,$2,$3,$4) g
  cross join lateral (
    select exists (select 1 from soft_dental.clinic_closures b where b.clinic_id=$1
      and b.starts_at < g.start_at + $4 * interval '1 minute' and b.ends_at > g.start_at) as blocked
  ) closure
  where g.start_at > now() order by g.start_at`

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

function validDay(value) {
  return typeof value === "string" && dayPattern.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

function validInstant(value) {
  return typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value))
}

async function jsonBody(req, max = 4096) {
  let text = ""
  for await (const chunk of req) {
    text += chunk
    if (text.length > max) fail(413, "La solicitud es demasiado grande.")
  }
  try {
    const value = JSON.parse(text)
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error()
    return value
  } catch {
    fail(400, "Solicitud inválida.")
  }
}

async function getSlots(db, from, to, duration = 60) {
  return (await db.query(slotsQuery, [clinicId, from, to, duration])).rows
}

async function ensureSlot(db, day, start, duration = 60) {
  if (!validDay(day) || !validInstant(start)) fail(400, "Selecciona un horario válido.")
  const slots = await getSlots(db, day, day, duration)
  if (!slots.some(slot => slot.free && +slot.start === Date.parse(start))) {
    fail(409, "Ese horario ya no está disponible.")
  }
}

async function transaction(pool, action) {
  const client = await pool.connect()
  try {
    await client.query("begin")
    const result = await action(client)
    await client.query("commit")
    return result
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
}

export function createAgendaApi(env = process.env) {
  const identify = createStaffAuthorizer(env, clinicId)
  let pool
  const getDatabase = () => {
    if (!env.DATABASE_URL) fail(503, "La conexión a Neon no está configurada en el servidor.")
    if (!pool) {
      const url = new URL(env.DATABASE_URL)
      if (!["postgres:", "postgresql:"].includes(url.protocol) ||
          url.username !== "soft_dental_api" || !url.hostname.endsWith(".neon.tech")) {
        fail(503, "Configura la conexión de Neon del rol soft_dental_api.")
      }
      url.searchParams.set("sslmode", "verify-full")
      pool = new Pool({ connectionString: url.toString(), max: 5, connectionTimeoutMillis: 5000, statement_timeout: 6000 })
      pool.on("error", () => console.error("Se cerró una conexión inactiva de Neon."))
    }
    return pool
  }

  return async function agendaApi(req, res, next) {
    const url = new URL(req.url || "/", "http://local")
    const route = url.pathname
    if (!portalRoutes.has(route) && !clinicalRoutes.has(route) &&
      !/^\/api\/(?:clinic|agenda(?:\/(?:reminder|status))?|reschedule)$/.test(route)) return next()
    const origin = req.headers.origin
    if (origin && origin === env.APP_ORIGIN) {
      res.setHeader("Access-Control-Allow-Origin", origin)
      res.setHeader("Vary", "Origin")
    }
    res.setHeader("Cache-Control", "no-store")
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Patient-Id, X-Record-Id, X-File-Name", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" }).end()
      return
    }
    const send = (status, data) => res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(data))
    try {
      const allowed = ["/api/clinic", "/api/public-site", "/api/public-slots", "/api/patients", "/api/clinical", "/api/clinical/catalog", "/api/staff/access"].includes(route)
        ? ["GET"] : ["/api/agenda", "/api/portal", "/api/patient", "/api/patient/deactivate", "/api/clinical/file"].includes(route) ? ["GET", "POST"] : ["POST"]
      if (!allowed.includes(req.method)) fail(405, "Método no permitido.")
      if (req.method === "POST" && route !== "/api/clinical/file" && !req.headers["content-type"]?.startsWith("application/json")) fail(415, "Se requiere JSON.")
      const db = getDatabase()
      if (clinicalRoutes.has(route)) {
        const context = {
          req, res, route, url, db, clinic: clinicId, identify: () => identify(req, db),
          transaction, jsonBody, validDay, enabled: env.ENABLE_NEON_CLINICAL === "true",
          filesEnabled: env.ENABLE_NEON_CLINICAL_FILES === "true",
        }
        if (route === "/api/clinical/file") {
          const attachment = await handleClinicalAttachment(context)
          if (attachment) return send(201, attachment)
          return
        }
        return send(200, await handleClinical(context))
      }
      if (portalRoutes.has(route)) {
        return send(200, await handlePortal({
          req, res, route, url, db, clinic: clinicId,
          identify: () => identify(req, db), transaction, jsonBody, fail, getSlots, ensureSlot, validDay,
          publicBookingEnabled: env.ENABLE_NEON_PUBLIC_BOOKING === "true",
        }))
      }
      if (route === "/api/clinic" && req.method === "GET") {
        const { rows } = await db.query("select name, timezone from soft_dental.clinics where name = $1 limit 1", ["Soft-Dental"])
        if (!rows[0]) fail(404, "No se encontró Soft-Dental.")
        return send(200, rows[0])
      }
      if (route === "/api/reschedule" && req.method === "POST") {
        const input = await jsonBody(req)
        if (typeof input.token !== "string" || !uuidPattern.test(input.token)) fail(404, "El enlace no es válido.")
        return send(200, await transaction(db, async client => {
          if (input.start) await client.query("select pg_advisory_xact_lock(hashtext($1))", [clinicId])
          const { rows } = await client.query(`
            select a.id, extract(epoch from (a.ends_at-a.starts_at))/60 as duration
            from soft_dental.appointment_reminders r join soft_dental.appointments a on a.id=r.appointment_id
            where r.token=$1 and r.sent_at is not null and r.used_at is null and r.expires_at>now()
              and a.clinic_id=$2 and a.status in ('pending','confirmed','waiting')
              and a.starts_at=r.original_start and a.ends_at>now()
            for update of r, a`, [input.token, clinicId])
          if (!rows[0]) fail(404, "El enlace expiró, ya se usó o la cita cambió.")
          const { id, duration } = rows[0]
          if (!input.start) {
            const { rows: dates } = await client.query(`
              select (now() at time zone timezone)::date::text as today,
                ((now() at time zone timezone)::date + 20)::text as last
              from soft_dental.clinics where id=$1`, [clinicId])
            const slots = await getSlots(client, dates[0].today, dates[0].last, Number(duration))
            return { slots: slots.filter(slot => slot.free) }
          }
          await ensureSlot(client, input.day, input.start, Number(duration))
          await client.query(`
            update soft_dental.appointments set starts_at=$2, ends_at=$2::timestamptz+$3*interval '1 minute'
            where id=$1`, [id, input.start, duration])
          await client.query("update soft_dental.appointment_reminders set used_at=now() where token=$1", [input.token])
          return { moved: true }
        }))
      }
      const staff = await identify(req, db)
      if (route === "/api/agenda" && req.method === "GET") {
        const from = url.searchParams.get("from"), to = url.searchParams.get("to")
        if (!validDay(from) || !validDay(to) || Date.parse(to)-Date.parse(from) > 41*86400000 || from > to) fail(400, "Periodo inválido.")
        const [appointments, slots, hours] = await Promise.all([
          db.query(`
            select a.id, coalesce(a.contact_name,'Paciente') as name, a.starts_at as start,
              a.status, a.contact_email is not null as "hasEmail",
              (a.starts_at at time zone c.timezone)::date::text as day,
              exists(select 1 from soft_dental.appointment_reminders r where r.appointment_id=a.id
                and r.original_start=a.starts_at and r.sent_at is not null) as reminded
            from soft_dental.appointments a join soft_dental.clinics c on c.id=a.clinic_id
            where a.clinic_id=$1 and a.starts_at >= ($2::date::timestamp at time zone c.timezone)
              and a.starts_at < (($3::date+1)::timestamp at time zone c.timezone)
            order by a.starts_at`, [clinicId, from, to]),
          getSlots(db, from, to),
          db.query("select distinct iso_weekday from soft_dental.clinic_hours where clinic_id=$1", [clinicId]),
        ])
        if (env.ENABLE_NEON_CLINICAL === "true") {
          const linked = await db.query(`select a.id,a.patient_id as "patientId", p.record_number::int as "recordNumber"
            from soft_dental.appointments a join soft_dental.patients p on p.clinic_id=a.clinic_id and p.id=a.patient_id
            where a.clinic_id=$1 and a.id=any($2::uuid[])`, [clinicId, appointments.rows.map(row => row.id)])
          const links = new Map(linked.rows.map(row => [row.id, row]))
          for (const row of appointments.rows) {
            const link = links.get(row.id)
            if (link) Object.assign(row, link)
          }
        }
        return send(200, { appointments: appointments.rows, slots, weekdays: hours.rows.map(row => row.iso_weekday), role: staff.role, canRemind: Boolean(env.RESEND_API_KEY && env.REMINDER_FROM && env.APP_ORIGIN) })
      }
      const input = await jsonBody(req)
      if (route === "/api/agenda/status") {
        const { id, current, next: nextStatus } = input
        const reason = typeof input.reason === "string" ? input.reason.trim() : ""
        if (typeof id !== "string" || !uuidPattern.test(id) ||
          (["cancelled", "no_show"].includes(nextStatus) && (reason.length < 3 || reason.length > 300))) {
          fail(400, "Selecciona una cita y agrega el motivo para cancelación o inasistencia.")
        }
        if (!permitsTransition(current, nextStatus, staff.role)) fail(403, "Tu perfil no puede realizar este cambio de estado.")
        return send(200, await transaction(db, async client => {
          const updated = await client.query(`
            update soft_dental.appointments set status=$4 where clinic_id=$1 and id=$2 and status=$3
            and ($4<>'no_show' or starts_at + interval '15 minutes' <= now())`,
          [clinicId, id, current, nextStatus])
          if (!updated.rowCount) fail(409, "El estado cambió o aún no transcurren los 15 minutos requeridos para registrar una inasistencia.")
          await client.query(`
            insert into soft_dental.agenda_status_history (appointment_id,changed_by,previous_status,next_status,reason)
            values ($1,$2,$3,$4,$5)`, [id, staff.staff_id, current, nextStatus, reason || null])
          return { updated: true }
        }))
      }
      if (route === "/api/agenda") {
        const patientId = input.patientId || null
        if (patientId && (env.ENABLE_NEON_CLINICAL !== "true" || typeof patientId !== "string" || !uuidPattern.test(patientId))) {
          fail(400, "Selecciona un paciente válido.")
        }
        let name = typeof input.name === "string" ? input.name.trim() : ""
        let email = typeof input.email === "string" ? input.email.trim() : ""
        if ((!patientId && name.length < 2) || name.length > 120 || (email && (email.length > 320 || !emailPattern.test(email)))) fail(400, "Revisa el nombre o correo.")
        await transaction(db, async client => {
          await client.query("select pg_advisory_xact_lock(hashtext($1))", [clinicId])
          if (patientId) {
            const { rows } = await client.query(`select full_name,email from soft_dental.patients
              where clinic_id=$1 and id=$2 and active for share`, [clinicId, patientId])
            if (!rows[0]) fail(409, "El paciente ya no está activo.")
            name = rows[0].full_name
            email ||= rows[0].email
          }
          await ensureSlot(client, input.day, input.start)
          if (patientId) {
            await client.query(`insert into soft_dental.appointments
              (clinic_id,contact_name,contact_email,starts_at,ends_at,status,created_by,patient_id)
              values ($1,$2,$3,$4,$4::timestamptz+interval '1 hour','confirmed',$5,$6)`,
            [clinicId, name, email || null, input.start, staff.staff_id, patientId])
          } else {
            await client.query(`insert into soft_dental.appointments
              (clinic_id,contact_name,contact_email,starts_at,ends_at,status,created_by)
              values ($1,$2,$3,$4,$4::timestamptz+interval '1 hour','confirmed',$5)`,
            [clinicId, name, email || null, input.start, staff.staff_id])
          }
        })
        return send(201, { created: true })
      }
      if (route !== "/api/agenda/reminder") fail(405, "Método no permitido.")
      if (!env.RESEND_API_KEY || !env.REMINDER_FROM || !env.APP_ORIGIN) fail(503, "El correo aún no está configurado.")
      if (typeof input.id !== "string" || !uuidPattern.test(input.id)) fail(400, "Cita inválida.")
      const { rows } = await db.query(`
        select a.id, a.contact_email, a.starts_at, c.timezone
        from soft_dental.appointments a join soft_dental.clinics c on c.id=a.clinic_id
        where a.id=$1 and a.clinic_id=$2 and a.contact_email is not null and a.ends_at>now()
          and a.status in ('pending','confirmed','waiting')
          and (a.starts_at at time zone c.timezone)::date=(now() at time zone c.timezone)::date`,
      [input.id, clinicId])
      const appointment = rows[0]
      if (!appointment) fail(409, "Solo puedes recordar citas vigentes de hoy con correo.")
      const result = await transaction(db, async client => {
        await client.query(`
          insert into soft_dental.appointment_reminders (appointment_id, original_start) values ($1,$2)
          on conflict (appointment_id, original_start) do nothing`, [appointment.id, appointment.starts_at])
        return (await client.query(`
          select token, sent_at from soft_dental.appointment_reminders where appointment_id=$1 and original_start=$2`,
        [appointment.id, appointment.starts_at])).rows[0]
      })
      if (result.sent_at) return send(200, { sent: true })
      const link = new URL("/", env.APP_ORIGIN)
      if (link.protocol !== "https:") fail(503, "La URL pública debe usar HTTPS.")
      link.hash = new URLSearchParams({ reprogramar: result.token }).toString()
      const when = new Intl.DateTimeFormat("es-MX", { timeZone: appointment.timezone, dateStyle: "full", timeStyle: "short" }).format(appointment.starts_at)
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `soft-dental/${result.token}` },
        body: JSON.stringify({ from: env.REMINDER_FROM, to: [appointment.contact_email], subject: "Tu cita de hoy | Soft-Dental", text: `Te recordamos tu cita para ${when} (hora de la clínica).\n\nSi necesitas cambiarla, elige otro horario aquí: ${link}` }),
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) fail(502, "El proveedor no confirmó el envío. Puedes reintentar.")
      await db.query("update soft_dental.appointment_reminders set sent_at=now() where token=$1", [result.token])
      return send(200, { sent: true })
    } catch (error) {
      if (error.code === "23P01") return send(409, { error: "Ese horario ya está ocupado." })
      if (error.code === "23505") return send(409, { error: "Ya existe un registro con ese nombre en la clínica." })
      if (error.status) return send(error.status, { error: error.message, code: error.publicCode })
      if (error.code === "42501" || error.code === "42P01" || error.code === "42883") {
        return send(503, { error: "La agenda en Neon aún no tiene instalados sus permisos o migraciones." })
      }
      console.error("Error en la API de agenda", error.code || error.name)
      return send(503, { error: "No se pudo completar la operación con el servidor." })
    }
  }
}
