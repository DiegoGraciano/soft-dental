const categories = new Set(["health", "aesthetic", "correction"])
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const panelDay = /^\d{4}-\d{2}-\d{2}$/
const phonePattern = /^[+()\d .-]{7,30}$/
export const portalRoutes = new Set(["/api/public-site", "/api/portal", "/api/public-slots", "/api/public-booking"])

function invalid(message) {
  throw Object.assign(new Error(message), { status: 400 })
}

function text(value, max, min = 0) {
  if (typeof value !== "string") invalid("Revisa los campos de texto.")
  const cleaned = value.trim()
  if (cleaned.length < min || cleaned.length > max) invalid(`Hay un texto fuera de longitud (${min} a ${max} caracteres).`)
  return cleaned
}

function httpUrl(value, map = false) {
  const raw = text(value, 1200)
  if (!raw) return ""
  let url
  try { url = new URL(raw) } catch { invalid("Ingresa una URL HTTPS válida.") }
  if (url.protocol !== "https:" || url.username || url.password ||
      (map && !(
        (["google.com", "www.google.com", "maps.google.com"].includes(url.hostname) && url.pathname.startsWith("/maps/embed"))
        || (["openstreetmap.org", "www.openstreetmap.org"].includes(url.hostname) && url.pathname === "/export/embed.html")
      ))) invalid(map ? "Usa una URL de mapa para insertar de Google Maps u OpenStreetMap." : "La foto debe usar una URL HTTPS.")
  return url.toString()
}

export function validatePortal(input) {
  if (!input || !Number.isInteger(input.revision) || input.revision < 0) invalid("Versión de publicación inválida.")
  const source = input.content
  if (!source || !source.sections || !Array.isArray(source.photos) || source.photos.length > 4) invalid("Revisa la portada.")
  const content = {
    clinicName: text(source.clinicName, 120, 2),
    welcome: text(source.welcome, 60),
    tagline: text(source.tagline, 320),
    phone: text(source.phone, 30),
    email: text(source.email, 320),
    address: text(source.address, 250),
    mapUrl: httpUrl(source.mapUrl, true),
    photos: source.photos.map(photo => {
      if (!photo) invalid("Revisa la foto de portada.")
      const url = httpUrl(photo.url)
      if (!url) invalid("Completa la URL de la foto o elimina la fila.")
      return { url, alt: text(photo.alt, 160, 2) }
    }),
    sections: Object.fromEntries([...categories].map(key => {
      const section = source.sections[key]
      if (!section) invalid("Completa las secciones de tratamientos.")
      return [key, { title: text(section.title, 100, 2), description: text(section.description, 400) }]
    })),
    hoursTitle: text(source.hoursTitle, 100, 2),
    footer: text(source.footer, 160),
    bookingEnabled: source.bookingEnabled === true,
  }
  if (content.phone && !phonePattern.test(content.phone)) invalid("Revisa el número de teléfono.")
  if (content.email && !emailPattern.test(content.email)) invalid("Revisa el correo de contacto.")
  if (!Array.isArray(input.hours) || input.hours.length > 28) invalid("Usa como máximo 28 bloques de horario.")
  const hours = input.hours.map(row => {
    if (!row || !Number.isInteger(row.day) || row.day < 1 || row.day > 7 ||
      !Number.isInteger(row.opens) || !Number.isInteger(row.closes) ||
      row.opens < 0 || row.closes > 1440 || row.closes - row.opens < 5) invalid("Revisa las horas de apertura y cierre.")
    return { day: row.day, opens: row.opens, closes: row.closes }
  }).sort((a, b) => a.day - b.day || a.opens - b.opens)
  if (hours.some((row, i) => i && row.day === hours[i - 1].day && row.opens < hours[i - 1].closes)) invalid("Dos bloques del mismo día se traslapan.")
  if (!Array.isArray(input.closures) || input.closures.length > 120 ||
    input.closures.some(day => typeof day !== "string" || !panelDay.test(day) ||
      !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day)) invalid("Revisa las fechas de cierre.")
  const closures = [...new Set(input.closures)].sort()
  if (!Array.isArray(input.services) || input.services.length > 70) invalid("El catálogo admite hasta 70 tratamientos.")
  const seen = new Set()
  const seenIds = new Set()
  const services = input.services.map(service => {
    if (!service || !categories.has(service.category)) invalid("Selecciona una sección del tratamiento.")
    const name = text(service.name, 120, 2)
    const key = name.toLocaleLowerCase("es-MX")
    if (seen.has(key)) invalid("No puede haber dos tratamientos con el mismo nombre.")
    seen.add(key)
    if (service.id && (typeof service.id !== "string" || !idPattern.test(service.id) || seenIds.has(service.id))) invalid("Hay un tratamiento repetido o desconocido.")
    if (service.id) seenIds.add(service.id)
    if (!Number.isFinite(service.minPrice) || service.minPrice < 0 || service.minPrice > 99999999 ||
      (service.maxPrice !== null && (!Number.isFinite(service.maxPrice) || service.maxPrice < service.minPrice || service.maxPrice > 99999999)) ||
      !Number.isInteger(service.duration) || service.duration < 5 || service.duration > 480) invalid("Revisa precio mínimo, máximo y duración (5 a 480 minutos).")
    return { id: service.id || null, name, category: service.category, description: text(service.description, 700),
      minPrice: service.minPrice, maxPrice: service.maxPrice, duration: service.duration, active: service.active === true }
  })
  if (content.bookingEnabled && (!hours.length || !services.some(service => service.active))) invalid("Para recibir citas, configura al menos un horario y un tratamiento visible.")
  return { revision: input.revision, content, hours, closures, services }
}

async function readPortal(db, clinic, admin) {
  const { rows } = await db.query(`
    select revision, content, published_at as "publishedAt",
      coalesce((select jsonb_agg(jsonb_build_object('day',iso_weekday,'opens',opens_minute,'closes',closes_minute)
        order by iso_weekday,opens_minute) from soft_dental.clinic_hours where clinic_id=$1),'[]') as hours,
      coalesce((select jsonb_agg(panel_day::text order by panel_day)
        from soft_dental.clinic_closures where clinic_id=$1 and panel_day is not null),'[]') as closures,
      coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'description',coalesce(description,''),
        'category',category,'minPrice',min_price,'maxPrice',max_price,'duration',duration_minutes,'active',active)
        order by public_order,name) from soft_dental.services where clinic_id=$1 and ($2 or active)),'[]') as services
    from soft_dental.public_site where clinic_id=$1`, [clinic, admin])
  if (admin) return rows[0]
  if (!rows[0]?.publishedAt) return { publishedAt: null }
  const { content, publishedAt, hours, services } = rows[0]
  return { content, publishedAt, hours, services }
}

export async function handlePortal(context) {
  const { req, route, url, db, clinic, identify, transaction, jsonBody, fail, getSlots, ensureSlot, validDay } = context
  if (route === "/api/public-site") {
    const site = await readPortal(db, clinic, false)
    if (site.content) site.content.bookingEnabled = Boolean(site.content.bookingEnabled && context.publicBookingEnabled)
    return site
  }
  if (route === "/api/portal") {
    const { role } = await identify()
    if (role !== "admin" && role !== "doctor") fail(403, "Solo el doctor o el administrador pueden publicar cambios.")
    if (req.method === "GET") return readPortal(db, clinic, true)
    const input = validatePortal(await jsonBody(req, 120000))
    return transaction(db, async client => {
      // Also serializes this clinic's public booking against changing schedules.
      await client.query("select pg_advisory_xact_lock(hashtext($1))", [clinic])
      const saved = await client.query(`
        update soft_dental.public_site set content=$3, revision=revision+1, published_at=now()
        where clinic_id=$1 and revision=$2`, [clinic, input.revision, input.content])
      if (!saved.rowCount) fail(409, "Otra sesión publicó cambios. Recarga el editor antes de volver a guardar.")
      await client.query("delete from soft_dental.clinic_hours where clinic_id=$1", [clinic])
      for (const hours of input.hours) await client.query(`
        insert into soft_dental.clinic_hours(clinic_id,iso_weekday,opens_minute,closes_minute) values($1,$2,$3,$4)`,
      [clinic, hours.day, hours.opens, hours.closes])
      await client.query("delete from soft_dental.clinic_closures where clinic_id=$1 and panel_day is not null", [clinic])
      for (const day of input.closures) await client.query(`
        insert into soft_dental.clinic_closures(clinic_id,starts_at,ends_at,panel_day)
        select id, $2::date::timestamp at time zone timezone, ($2::date+1)::timestamp at time zone timezone, $2
        from soft_dental.clinics where id=$1`, [clinic, day])
      const allIds = input.services.flatMap(service => service.id ? [service.id] : [])
      await client.query("update soft_dental.services set active=false where clinic_id=$1 and not (id=any($2::uuid[])) and active", [clinic, allIds])
      for (const [order, item] of input.services.entries()) {
        const values = [clinic, item.name, item.description, item.category, item.minPrice, item.maxPrice, item.duration, item.active, order]
        if (item.id) {
          const updated = await client.query(`
            update soft_dental.services set name=$2,description=$3,category=$4,min_price=$5,max_price=$6,
              duration_minutes=$7,active=$8,public_order=$9 where clinic_id=$1 and id=$10`, [...values, item.id])
          if (!updated.rowCount) fail(409, "El catálogo cambió. Recarga el editor.")
        } else {
          await client.query(`
            insert into soft_dental.services (clinic_id,name,description,category,min_price,max_price,duration_minutes,active,public_order)
            values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, values)
        }
      }
      return readPortal(client, clinic, true)
    })
  }

  const bookingService = async (client, service, day) => {
    if (!validDay(day) || typeof service !== "string" || !idPattern.test(service)) fail(400, "Selecciona una fecha y un tratamiento.")
    const { rows } = await client.query(`
      select s.duration_minutes as duration
      from soft_dental.services s join soft_dental.public_site p on p.clinic_id=s.clinic_id
      join soft_dental.clinics c on c.id=s.clinic_id
      where s.clinic_id=$1 and s.id=$2 and s.active and p.published_at is not null
        and p.content->'bookingEnabled'='true'::jsonb
        and $3::date between (now() at time zone c.timezone)::date and (now() at time zone c.timezone)::date + 60`,
    [clinic, service, day])
    if (!rows[0]) fail(409, "La reserva no está habilitada para ese tratamiento o fecha.")
    return rows[0].duration
  }
  if (!context.publicBookingEnabled) fail(503, "Las nuevas reservas aún no están habilitadas en este servidor.")
  if (route === "/api/public-slots") {
    const day = url.searchParams.get("day"), service = url.searchParams.get("service")
    const duration = await bookingService(db, service, day)
    return { slots: (await getSlots(db, day, day, duration)).filter(slot => slot.free) }
  }
  const input = await jsonBody(req)
  const name = text(input.name, 120, 2), email = text(input.email, 320, 5).toLowerCase()
  const phone = text(input.phone, 30, 7), comments = text(input.comments ?? "", 500)
  if (!emailPattern.test(email) || !phonePattern.test(phone) || phone.replace(/\D/g, "").length < 7) fail(400, "Revisa el teléfono y el correo.")
  return transaction(db, async client => {
    await client.query("select pg_advisory_xact_lock(hashtext($1))", [clinic])
    const duration = await bookingService(client, input.service, input.day)
    await ensureSlot(client, input.day, input.start, duration)
    const quota = await client.query(`
      insert into soft_dental.public_booking_throttle(clinic_id,window_start,requests)
      values ($1,date_trunc('hour',now()),1)
      on conflict (clinic_id) do update set window_start=excluded.window_start,
        requests=case when soft_dental.public_booking_throttle.window_start=excluded.window_start then soft_dental.public_booking_throttle.requests+1 else 1 end
      where soft_dental.public_booking_throttle.window_start<>excluded.window_start or soft_dental.public_booking_throttle.requests<12
      returning requests`, [clinic])
    if (!quota.rowCount) fail(429, "Se alcanzó el límite temporal de solicitudes. Contacta a la clínica.")
    await client.query(`
      insert into soft_dental.appointments (clinic_id,service_id,contact_name,contact_email,contact_phone,notes,starts_at,ends_at,status,source)
      values ($1,$2,$3,$4,$5,$6,$7,$7::timestamptz+$8*interval '1 minute','pending','website')`,
    [clinic, input.service, name, email, phone, comments || null, input.start, duration])
    return { booked: true }
  })
}
