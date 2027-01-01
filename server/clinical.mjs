const key = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const phonePattern = /^[+\d ().-]+$/
const teeth = { sano: "healthy", caries: "caries", resina: "resin", extraccion: "extraction" }
export const clinicalRoutes = new Set([
  "/api/patients", "/api/patient", "/api/patient/deactivate",
  "/api/clinical", "/api/clinical/draft", "/api/clinical/allergy",
  "/api/clinical/catalog", "/api/clinical/plan", "/api/staff/access",
  "/api/clinical/file",
])

function fail(status, message, code) {
  throw Object.assign(new Error(message), { status, publicCode: code })
}

export function requireClinicalRole(role) {
  if (role !== "admin" && role !== "doctor") fail(403, "Solo el personal clínico puede consultar o modificar expedientes.")
}

function id(value, optional = false) {
  if (optional && !value) return null
  if (typeof value !== "string" || !key.test(value)) fail(400, "Identificador inválido.")
  return value
}

function text(value, length, minimum = 0) {
  if (typeof value !== "string") fail(400, "Revisa los campos del formulario.")
  const clean = value.trim()
  if (clean.length > length || clean.length < minimum) fail(400, `Revisa los campos de texto (${minimum} a ${length} caracteres).`)
  return clean
}

function phone(value) {
  const clean = text(value, 30, 7)
  const count = clean.replace(/\D/g, "").length
  if (!phonePattern.test(clean) || count < 7 || count > 15) fail(400, "Ingresa un número válido de 7 a 15 dígitos.")
  return clean
}

function date(value, validDay) {
  if (value == null || value === "") return null
  if (!validDay(value)) fail(400, "Revisa la fecha ingresada.")
  return value
}

function finite(value, min, max) {
  if (value == null) return null
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) fail(400, "Revisa los datos numéricos.")
  return value
}

const openStatus = "'pending','confirmed','waiting','in_progress'"
const patientFields = `id, full_name as "fullName", coalesce(birth_date::text,'') as "birthDate", phone,
  coalesce(whatsapp,'') as whatsapp, coalesce(email,'') as email, sex, coalesce(address,'') as address,
  to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "updatedAt"`

async function existsPatient(db, clinic, patientId, lock = false) {
  const { rows } = await db.query(`
    select id,active from soft_dental.patients where clinic_id=$1 and id=$2 ${lock ? "for update" : ""}`, [clinic, patientId])
  if (!rows[0]) fail(404, "No se encontró al paciente.")
  return rows[0]
}

export const clinicalFileLimit = 20 * 1024 * 1024
const fileColumns = "id,original_name,mime_type,size_bytes,category,created_at"
const signatures = {
  "application/pdf": value => value.subarray(0, 5).toString("ascii") === "%PDF-",
  "image/jpeg": value => value.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  "image/png": value => value.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/webp": value => value.subarray(0, 4).toString("ascii") === "RIFF" && value.subarray(8, 12).toString("ascii") === "WEBP",
}

export function validateClinicalAttachment(type, body) {
  if (!Buffer.isBuffer(body) || !body.length || body.length > clinicalFileLimit ||
    !Object.hasOwn(signatures, type) || !signatures[type](body)) fail(400, "El archivo no coincide con un PDF, JPEG, PNG o WebP válido.")
}

export async function handleClinicalAttachment(ctx) {
  const { req, res, url, db, clinic, identify, transaction, enabled, filesEnabled } = ctx
  if (!enabled || !filesEnabled) fail(503, "Los adjuntos privados todavía no están habilitados.")
  const staff = await identify()
  requireClinicalRole(staff.role)
  if (req.method === "GET") {
    const { rows } = await db.query(`select ${fileColumns},body from soft_dental.clinical_files where clinic_id=$1 and id=$2`,
      [clinic, id(url.searchParams.get("id"))])
    const file = rows[0]
    if (!file) fail(404, "El archivo no está disponible.")
    const safeName = file.original_name.replace(/[^\w.-]/g, "_").slice(0, 180) || "archivo"
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Length": file.size_bytes,
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    }).end(file.body)
    return null
  }
  const type = req.headers["content-type"] || ""
  if (!Object.hasOwn(signatures, type)) fail(415, "Selecciona un PDF, JPEG, PNG o WebP.")
  const patientId = id(req.headers["x-patient-id"])
  const recordId = id(req.headers["x-record-id"], true)
  let filename
  try { filename = decodeURIComponent(req.headers["x-file-name"] || "").replace(/[\u0000-\u001f\u007f/\\]/g, "_") }
  catch { fail(400, "El nombre del archivo no es válido.") }
  filename = text(filename, 180, 1)
  if (Number(req.headers["content-length"]) > clinicalFileLimit) fail(413, "El archivo supera los 20 MB.")
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > clinicalFileLimit) fail(413, "El archivo supera los 20 MB.")
    chunks.push(chunk)
  }
  const body = Buffer.concat(chunks)
  validateClinicalAttachment(type, body)
  return transaction(db, async client => {
    if (!(await existsPatient(client, clinic, patientId, true)).active) fail(409, "El paciente está inactivo.")
    const { rows } = await client.query(`insert into soft_dental.clinical_files
      (clinic_id,patient_id,clinical_record_id,uploaded_by,original_name,mime_type,category,body)
      values ($1,$2,$3,$4,$5,$6,$7,$8) returning ${fileColumns}`,
    [clinic, patientId, recordId, staff.staff_id, filename, type, type === "application/pdf" ? "pdf" : "xray", body])
    return rows[0]
  })
}

export async function handleClinical(ctx) {
  const { route, req, url, db, clinic, identify, transaction, jsonBody, validDay } = ctx
  if (route === "/api/staff/access") {
    const staff = await identify()
    return { role: staff.role, clinicalEnabled: Boolean(ctx.enabled) }
  }
  if (!ctx.enabled) fail(503, "El módulo clínico de Neon todavía no está habilitado.")
  const staff = await identify()
  if (route.startsWith("/api/clinical")) requireClinicalRole(staff.role)
  if (route === "/api/patient/deactivate" && staff.role !== "admin") fail(403, "Solo un administrador puede desactivar pacientes.")
  if (route === "/api/patients") {
    const size = Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get("size") || "20", 10) || 20))
    const page = Math.max(0, Math.min(10000, Number.parseInt(url.searchParams.get("page") || "0", 10) || 0))
    const search = (url.searchParams.get("q") || "").trim().slice(0, 80).replace(/[%_\\]/g, "")
    const { rows } = await db.query(`
      with matched as (
        select id, record_number, full_name, birth_date::text, phone from soft_dental.patients
        where clinic_id=$1 and active and (full_name ilike '%'||$2||'%' or phone ilike '%'||$2||'%')
      ), page as (select * from matched order by full_name,id limit $3 offset $4)
      select (select count(*)::int from matched) as total,
        coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object(
          'last_consultation',(select max(a.starts_at) from soft_dental.appointments a where a.clinic_id=$1 and a.patient_id=p.id and a.status='completed'),
          'next_appointment',(select min(a.starts_at) from soft_dental.appointments a where a.clinic_id=$1 and a.patient_id=p.id and a.starts_at>=now() and a.status in (${openStatus})))
          order by p.full_name,p.id) from page p),'[]') as rows`, [clinic, search, size, page * size])
    return rows[0]
  }
  if (route === "/api/patient" && req.method === "GET") {
    const { rows } = await db.query(`select ${patientFields} from soft_dental.patients where clinic_id=$1 and id=$2 and active`,
      [clinic, id(url.searchParams.get("id"))])
    if (!rows[0]) fail(404, "No se encontró al paciente activo.")
    return rows[0]
  }
  if (route === "/api/patient/deactivate" && req.method === "GET") {
    const patientId = id(url.searchParams.get("id"))
    await existsPatient(db, clinic, patientId)
    const { rows } = await db.query(`
      select count(*)::int as "openAppointments" from soft_dental.appointments where clinic_id=$1 and patient_id=$2 and status in (${openStatus})`,
    [clinic, patientId])
    return rows[0]
  }
  if (route === "/api/clinical" && req.method === "GET") {
    const patientId = id(url.searchParams.get("id"))
    await existsPatient(db, clinic, patientId)
    const [history, allergies, records, files] = await Promise.all([
      db.query(`select consultation_reason,chronic_conditions,chronic_condition_details,current_medications,
        dental_history,blood_pressure,weight_kg,temperature_c
        from soft_dental.medical_histories where clinic_id=$1 and patient_id=$2`, [clinic, patientId]),
      db.query("select id,allergen,reaction from soft_dental.patient_allergies where clinic_id=$1 and patient_id=$2 and active order by created_at", [clinic, patientId]),
      db.query(`select r.id,r.appointment_id,r.diagnosis,r.clinical_notes,r.patient_instructions,r.outcome,r.next_review_date::text,r.status,r.created_at,
        to_char(r.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at,
        coalesce((select jsonb_agg(jsonb_build_object('tooth_number',o.tooth_number,'condition',o.condition))
          from soft_dental.odontogram_entries o where o.clinical_record_id=r.id),'[]') as odontogram_entries
        from soft_dental.clinical_records r where clinic_id=$1 and patient_id=$2 order by created_at desc limit 100`,
      [clinic, patientId]),
      ctx.filesEnabled ? db.query(`select ${fileColumns} from soft_dental.clinical_files
        where clinic_id=$1 and patient_id=$2 order by created_at desc limit 200`, [clinic, patientId]) : { rows: [] },
    ])
    return { history: history.rows[0] || null, allergies: allergies.rows, records: records.rows, files: files.rows, filesEnabled: Boolean(ctx.filesEnabled) }
  }
  if (route === "/api/clinical/catalog") {
    const { rows } = await db.query(`select id,name,coalesce(description,'') as detail, min_price::float8 as price,
      max_price::float8 as "maxPrice", category from soft_dental.services where clinic_id=$1 and active order by public_order,name`, [clinic])
    return rows
  }

  const input = await jsonBody(req, 32000)
  if (route === "/api/patient") {
    const payload = input.patient
    if (!payload || typeof payload !== "object") fail(400, "Captura los datos del paciente.")
    const name = text(payload.fullName, 120, 2).replace(/\s+/g, " ")
    const dob = date(payload.birthDate, validDay)
    const telephone = phone(payload.phone)
    const whatsapp = payload.whatsapp ? phone(payload.whatsapp) : telephone
    const email = text(payload.email ?? "", 320).toLowerCase() || null
    const address = text(payload.address ?? "", 500) || null
    if ((dob && dob > new Date().toISOString().slice(0, 10)) || (email && !emailPattern.test(email)) ||
      !["female", "male", "other", "unspecified"].includes(payload.sex)) fail(400, "Revisa la fecha de nacimiento, el correo o el sexo.")
    const values = [clinic, name, dob, telephone, whatsapp, email, payload.sex, address]
    if (!input.id) {
      const { rows } = await db.query(`insert into soft_dental.patients
        (clinic_id,full_name,birth_date,phone,whatsapp,email,sex,address,created_by)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning ${patientFields}`, [...values, staff.staff_id])
      return rows[0]
    }
    if (!validRevision(input.updatedAt)) fail(400, "Falta la versión del registro.")
    const { rows } = await db.query(`update soft_dental.patients set full_name=$2,birth_date=$3,phone=$4,whatsapp=$5,
      email=$6,sex=$7,address=$8,updated_at=clock_timestamp()
      where clinic_id=$1 and id=$9 and active and updated_at=$10 returning ${patientFields}`,
    [...values, id(input.id), input.updatedAt])
    if (!rows[0]) fail(409, "El registro cambió. Ciérralo y vuelve a abrirlo.", "patient_conflict")
    return rows[0]
  }
  if (route === "/api/patient/deactivate") {
    const patientId = id(input.id)
    const reason = text(input.reason, 500, 5)
    return transaction(db, async client => {
      const patient = await existsPatient(client, clinic, patientId, true)
      if (!patient.active) fail(409, "El paciente ya está desactivado.")
      const open = await client.query(`select id,status from soft_dental.appointments
        where clinic_id=$1 and patient_id=$2 and status in (${openStatus}) for update`, [clinic, patientId])
      if (open.rowCount && input.cancelOpenAppointments !== true) fail(409, "Confirma la cancelación de las citas abiertas.", "open_appointments")
      for (const appointment of open.rows) {
        await client.query("update soft_dental.appointments set status='cancelled' where clinic_id=$1 and id=$2", [clinic, appointment.id])
        await client.query(`insert into soft_dental.agenda_status_history (appointment_id,changed_by,previous_status,next_status,reason)
          values ($1,$2,$3,'cancelled',$4)`, [appointment.id, staff.staff_id, appointment.status, reason.slice(0, 300)])
      }
      await client.query("update soft_dental.patients set active=false,updated_at=clock_timestamp() where clinic_id=$1 and id=$2", [clinic, patientId])
      await client.query("insert into soft_dental.patient_deactivations (patient_id,changed_by,reason) values ($1,$2,$3)", [patientId, staff.staff_id, reason])
      return { ok: true }
    })
  }
  if (route === "/api/clinical/allergy") {
    if (input.remove === true) {
      const result = await db.query(`update soft_dental.patient_allergies set active=false
        where clinic_id=$1 and id=$2 and active`, [clinic, id(input.id)])
      if (!result.rowCount) fail(404, "La alergia no está disponible.")
      return { ok: true }
    }
    const patientId = id(input.patientId)
    const { rows } = await db.query(`insert into soft_dental.patient_allergies
      (clinic_id,patient_id,allergen,reaction,created_by)
      select $1,p.id,$3,$4,$5 from soft_dental.patients p where p.clinic_id=$1 and p.id=$2 and p.active
      returning id,allergen,reaction`, [clinic, patientId, text(input.allergen, 120, 2), text(input.reaction ?? "", 400) || null, staff.staff_id])
    if (!rows[0]) fail(404, "El paciente no está activo.")
    return rows[0]
  }
  if (route === "/api/clinical/plan") {
    const patientId = id(input.patientId)
    const recordId = id(input.recordId, true)
    if (!Array.isArray(input.serviceIds) || !input.serviceIds.length || input.serviceIds.length > 60) fail(400, "Selecciona los tratamientos.")
    const serviceIds = [...new Set(input.serviceIds.map(value => id(value)))]
    return transaction(db, async client => {
      if (!(await existsPatient(client, clinic, patientId, true)).active) fail(409, "El paciente está inactivo.")
      const catalog = await client.query(`select id,name,min_price,max_price from soft_dental.services
        where clinic_id=$1 and active and id=any($2::uuid[]) for share`, [clinic, serviceIds])
      if (catalog.rowCount !== serviceIds.length) fail(409, "Un tratamiento ya no está disponible. Actualiza el catálogo.")
      const { rows } = await client.query(`insert into soft_dental.treatment_plans (clinic_id,patient_id,clinical_record_id,created_by)
        values($1,$2,$3,$4) returning id`, [clinic, patientId, recordId, staff.staff_id])
      for (const service of catalog.rows) await client.query(`insert into soft_dental.treatment_plan_items
        (plan_id,service_id,service_name,unit_price,max_price) values($1,$2,$3,$4,$5)`,
      [rows[0].id, service.id, service.name, service.min_price, service.max_price])
      return rows[0]
    })
  }
  return saveDraft(ctx, input, staff)
}

function validRevision(value) {
  return typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(value) && Number.isFinite(Date.parse(value))
}

export function validateTeeth(states) {
  if (!states || typeof states !== "object" || Array.isArray(states)) fail(400, "Revisa el odontograma.")
  return Object.entries(states).map(([tooth, condition]) => {
    if (!/^[1-4][1-8]$/.test(tooth) || typeof condition !== "string" || !Object.hasOwn(teeth, condition)) fail(400, "Hay una pieza o condición dental inválida.")
    return [Number(tooth), teeth[condition]]
  })
}

async function saveDraft({ db, clinic, transaction, validDay }, input, staff) {
  const patientId = id(input.patientId), appointmentId = id(input.appointmentId, true), recordId = id(input.recordId, true)
  const revision = input.updatedAt
  if (recordId && !validRevision(revision)) fail(400, "Actualiza el expediente antes de editarlo.")
  const history = input.history
  if (!history || !Array.isArray(history.chronicConditions) || history.chronicConditions.length > 24) fail(400, "Revisa los antecedentes.")
  const conditions = history.chronicConditions.map(value => text(value, 90, 1))
  const status = input.status ?? "draft"
  if (!["draft", "completed"].includes(status)) fail(400, "Estado de expediente inválido.")
  const diagnosis = text(input.diagnosis ?? "", 4000)
  const instructions = text(input.instructions ?? "", 4000) || null
  const outcome = text(input.outcome ?? "", 4000) || null
  const nextDate = date(input.nextReviewDate, validDay)
  const odontogram = validateTeeth(input.toothStates)
  return transaction(db, async client => {
    if (!(await existsPatient(client, clinic, patientId, true)).active) fail(409, "El paciente está inactivo.")
    let appointmentStatus
    if (appointmentId) {
      const appointment = await client.query("select id,status from soft_dental.appointments where clinic_id=$1 and patient_id=$2 and id=$3 for update", [clinic, patientId, appointmentId])
      if (!appointment.rowCount) fail(409, "La cita no pertenece a este expediente.")
      appointmentStatus = appointment.rows[0].status
      if (status === "completed" && !["in_progress", "completed"].includes(appointmentStatus)) {
        fail(409, "Primero inicia la consulta en la agenda.")
      }
    }
    const fields = [clinic, patientId, appointmentId, staff.staff_id, diagnosis, instructions, outcome, nextDate, status]
    const version = `id,to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at`
    const { rows } = recordId
      ? await client.query(`update soft_dental.clinical_records set diagnosis=$5,patient_instructions=$6,outcome=$7,
        next_review_date=$8,status=$9,updated_at=clock_timestamp(),completed_at=case when $9='completed' then now() end
        where clinic_id=$1 and patient_id=$2 and appointment_id is not distinct from $3 and doctor_id=$4
          and id=$10 and updated_at=$11 and status='draft' returning ${version}`, [...fields, recordId, revision])
      : await client.query(`insert into soft_dental.clinical_records
        (clinic_id,patient_id,appointment_id,doctor_id,diagnosis,patient_instructions,outcome,next_review_date,status,completed_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,case when $9='completed' then now() end)
        on conflict do nothing returning ${version}`, fields)
    if (!rows[0]) fail(409, "El expediente cambió, es de otro profesional o ya fue concluido. Vuelve a abrirlo.")
    await client.query(`insert into soft_dental.medical_histories
      (clinic_id,patient_id,consultation_reason,chronic_conditions,chronic_condition_details,current_medications,dental_history,
        blood_pressure,weight_kg,temperature_c,updated_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      on conflict(patient_id) do update set consultation_reason=excluded.consultation_reason,chronic_conditions=excluded.chronic_conditions,
        chronic_condition_details=excluded.chronic_condition_details,current_medications=excluded.current_medications,
        dental_history=excluded.dental_history,blood_pressure=excluded.blood_pressure,weight_kg=excluded.weight_kg,
        temperature_c=excluded.temperature_c,updated_by=excluded.updated_by,updated_at=clock_timestamp()`,
    [clinic, patientId, text(history.consultationReason, 4000), conditions, text(history.chronicConditionDetails, 4000),
      text(history.currentMedications, 4000), text(history.dentalHistory, 4000), text(history.bloodPressure, 40),
      finite(history.weightKg, 1, 500), finite(history.temperatureC, 25, 50), staff.staff_id])
    await client.query("delete from soft_dental.odontogram_entries where clinical_record_id=$1", [rows[0].id])
    for (const [tooth, condition] of odontogram) {
      await client.query("insert into soft_dental.odontogram_entries (clinical_record_id,tooth_number,condition) values($1,$2,$3)",
        [rows[0].id, tooth, condition])
    }
    if (status === "completed" && appointmentStatus === "in_progress") {
      await client.query("update soft_dental.appointments set status='completed' where clinic_id=$1 and id=$2", [clinic, appointmentId])
      await client.query(`insert into soft_dental.agenda_status_history(appointment_id,changed_by,previous_status,next_status,reason)
        values($1,$2,'in_progress','completed','Expediente concluido')`, [appointmentId, staff.staff_id])
    }
    return rows[0]
  })
}
