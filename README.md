# Soft-Dental

Aplicación React/Vite y API de agenda Node.js. La agenda de demostración
está disponible en `/?vista=agenda-demo`, sin credenciales y sin guardar
ni enviar datos. El enlace **Ver agenda de demostración** aparece en la
landing si se mantiene configurada la integración anterior.

## Agenda en Neon

1. En Neon, aplica [`database/neon/002_agenda.sql`](database/neon/002_agenda.sql)
   como propietario en `axial-dev`, después de `001_core.sql`.
2. Aplica [`database/neon/003_portal.sql`](database/neon/003_portal.sql).
   Los horarios semanales y los cierres se editan desde **Sitio público** en
   el panel; ya no se configuran diariamente con SQL.
3. Vincula al personal existente: crea una fila en `soft_dental.staff` con
   `auth_issuer` igual a `https://<proyecto-supabase>/auth/v1` (usa el dominio
   real del proyecto), y `auth_subject` igual al UUID del usuario en Supabase
   Auth. Vincula su `id` a `soft_dental.clinic_members` con el ID de Soft-Dental
   definido en `001_core.sql` y el rol correspondiente. No uses el correo
   como identificador. En las fases 001–003 el rol no tiene acceso a pacientes;
   para la fase clínica aplica exclusivamente los permisos de `004_clinical.sql`
   y conserva su cadena en el servidor.

### Despliegue de la API

En un servicio Node.js, como Render, instala con `pnpm install --frozen-lockfile`
y usa `pnpm start:api` para iniciar. Configura estas variables **en ese servidor**:

| Variable | Uso |
| --- | --- |
| `DATABASE_URL` | Conexión TLS de `soft_dental_api` en Neon. |
| `VITE_AUTH0_DOMAIN`, `VITE_AUTH0_CLIENT_ID`, `VITE_AUTH0_AUDIENCE` | Configuración pública de Auth0. Usa los mismos tres valores en el frontend y la API de pruebas. |
| `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` | Solo en instalaciones que todavía usen el acceso anterior, sin configuración Auth0. |
| `APP_ORIGIN` | Origen HTTPS exacto del frontend, sin barra final. CORS y dominio del enlace de reprogramación. |
| `RESEND_API_KEY` y `REMINDER_FROM` | Habilitar correo con un remitente de dominio verificado. |
| `ENABLE_NEON_PUBLIC_BOOKING` | `true` solo después de probar el corte de agenda. Si falta, no se aceptan reservas públicas en Neon. |
| `ENABLE_NEON_CLINICAL` | `true` después de aplicar `004_clinical.sql` y vincular las cuentas del personal. |
| `ENABLE_NEON_CLINICAL_FILES` | `true` para probar adjuntos privados en la rama de desarrollo. Usa datos ficticios antes de revisar retención y respaldos. |

Prueba `GET /api/clinic` en el servicio. Debe responder con el nombre y la
zona horaria. En un frontend desplegado aparte, configura
`VITE_AGENDA_API_URL` con el origen público de esa API. La vista de desarrollo
de Vite también sirve `/api/*` cuando tiene las variables privadas en su
entorno de servidor. No publiques `DATABASE_URL` ni la clave de Resend como
variables `VITE_*`. Para forzar el portal Neón en una instalación de mismo
origen, usa `VITE_USE_NEON_PORTAL=true`; así no se ofrece una reserva en
Supabase si la nueva API está fuera de servicio.

El calendario de Neon permanece detrás de la sesión del panel. El enlace de
reprogramación enviado al paciente no necesita cuenta; vence, se usa una
sola vez y solo permite cambiar esa cita a un turno libre. No incluyas datos
clínicos en correos ni uses pacientes reales en la demostración.

## Guía del doctor: configurar y publicar

1. Entra a **Panel → Sitio público**, o prueba
   `/?vista=editor-demo` sin iniciar sesión. La demostración no publica
   cambios reales.
2. En **Contenido y contacto**, configura nombre, saludo, descripción,
   teléfono, correo, dirección, mapa, fotos públicas HTTPS y pie de página.
   Los mapas aceptan enlaces **para insertar**, no el enlace corto de
   compartir. Las fotos no deben contener datos de pacientes.
3. En **Horarios y cierres**, agrega uno o más bloques por día y las fechas
   que quieras cerrar. Sin bloques, ese día permanece cerrado. Un cierre
   impide tomar nuevas citas; no cancela citas existentes.
4. En **Tratamientos**, puedes cargar el catálogo inicial o agregar tus
   propios servicios. Edita el nombre, la descripción, el precio, la
   duración y la visibilidad de cada tratamiento.
5. Pulsa **Publicar cambios**. Abre el sitio en otra ventana para comprobar
   que se ve la publicación de Neon, no un cambio local del navegador.
6. Solo después de probar la agenda en Neon con datos inventados, activa
   **Mostrar la opción de reservar en el sitio** y habilita las reservas
   en el servidor. Una solicitud llega por confirmar a la agenda, donde el
   personal puede confirmarla o cancelarla. La cancelación libera el turno.

## Activar el expediente y el cotizador en Neon

1. Aplica [`database/neon/004_clinical.sql`](database/neon/004_clinical.sql)
   **después de `003_portal.sql`**, en `axial-dev`. No copies pacientes o
   expedientes antiguos: esta instalación empieza vacía.
2. Configura `ENABLE_NEON_CLINICAL=true` en el servidor y
   `VITE_USE_NEON_CLINICAL=true` en el frontend. La primera activa las rutas
   de datos; la segunda conecta el panel a esas rutas. Las escrituras no
   recurren a Supabase cuando la API no responde.
3. En **Sitio público**, publica al menos un tratamiento. En **Pacientes**,
   registra una persona ficticia. En **Agenda → Nueva cita**, busca el
   paciente y selecciónalo por el número de expediente. Confirma y, como
   doctor, inicia la consulta.
4. En **Ver expediente**, guarda un borrador, agrega una alergia de prueba,
   cambia una pieza dental y guarda un plan. Recarga para verificar el
   guardado. El plan conserva los precios del catálogo al guardarlo. Al
   concluir desde el expediente, la cita en consulta pasa a atendida.
5. Comprueba que recepción puede gestionar el directorio y marcar llegadas,
   pero no leer expedientes, descargar archivos ni iniciar consultas. Solo
   un administrador puede desactivar pacientes. La API activa tiene acceso
   a las tablas requeridas: **no uses su contraseña como usuario de personal**.
6. Para probar archivos, habilita `ENABLE_NEON_CLINICAL_FILES=true`. La API
   guarda adjuntos privados de hasta 20 MB y sirve solo descargas autenticadas.
   Actualmente se guardan en PostgreSQL, no en una carpeta pública. Antes
   de usar documentos reales, revisa crecimiento de respaldos, retención,
   restauración y análisis de archivos; la comprobación de formato no es
   un análisis antimalware.

## Activar y probar Auth0 sin cortar el acceso anterior

1. En **Auth0 → Applications → Soft-Dental Dev → Settings**, usa una
   aplicación **Single Page Application**, sin Client Secret, y agrega la
   URL exacta que ves en la barra del navegador al abrir Soft-Dental en una
   pestaña independiente a **Allowed Callback URLs** y **Allowed Logout
   URLs**. Usa la URL sin parámetros ni fragmento, conservando la barra
   final si esa es su ruta. En **Allowed Web Origins**, agrega solo el
   origen (`https://tu-dominio`, sin ruta). No uses `*`. Abre la vista
   fuera del iframe para probar redirecciones y restauración de sesión.
2. En la API de Auth0 usa **RS256** y configura su **Identifier** como
   `VITE_AUTH0_AUDIENCE`, distinto del Client ID. Mantén deshabilitado el
   registro público de personal y crea las cuentas de prueba en **User
   Management → Users**. No hacen falta permisos o un cliente de máquina
   para la API de administración de Auth0. Usa MFA para el personal en
   producción.
3. En `axial-dev`, aplica [`005_staff_identities.sql`](database/neon/005_staff_identities.sql)
   después de `004_clinical.sql`. Vincula una cuenta Auth0 a su ID interno
   de personal de Neon. En **Auth0 → Users → Details**, toma el **User ID**
   tal como aparece (`auth0|…` para una cuenta de contraseña), no el correo.

   Para personal que **ya tiene** una membresía en Neon, ejecuta una vez
   como propietario, reemplazando los tres valores:

   ```sql
   INSERT INTO soft_dental.staff_identities (issuer, subject, staff_id)
   SELECT 'https://TU-DOMINIO-AUTH0/', 'auth0|TU-USER-ID', m.staff_id
   FROM soft_dental.clinic_members m
   WHERE m.clinic_id = '00000000-0000-0000-0000-000000000001'
     AND m.staff_id = 'UUID-DEL-PERSONAL-EN-NEON'
     AND m.active;
   ```

   El emisor lleva `https://` y termina en `/`. El `staff_id` se conserva
   para no romper la autoría de citas y expedientes. Confirma `INSERT 0 1`.
   Si el doctor **todavía no existe como personal en Neon**, el dueño de la
   base debe crear primero su fila en `soft_dental.staff` y su membresía
   en `soft_dental.clinic_members` con el rol `admin` o `doctor` que
   corresponda, como se describe al inicio. Para una cuenta nueva
   exclusivamente Auth0 usa el emisor y el User ID del ejemplo en los
   campos `auth_issuer` y `auth_subject` de esa fila, y entonces agrega su
   identidad en `staff_identities`. No concedas escrituras de identidades
   a `soft_dental_api` ni asignes roles utilizando el correo.
4. Despliega el frontend y la API de **pruebas** con los mismos valores de
   Domain, Client ID y Audience. El panel usa Auth0 cuando se configura;
   la API no vuelve a Supabase si un token Auth0 falla. Primero comprueba
   `GET /api/clinic` para verificar Neon; el panel consulta `/api/staff/access`
   después del regreso de Auth0. Quien no tenga membresía activa puede
   autenticarse en Auth0, pero no podrá abrir el panel.
5. Prueba doctor/administrador, recepción, una cuenta no vinculada y una
   membresía desactivada. Recarga la página, cierra sesión y abre una
   ventana privada para verificar el cierre. No cambies producción hasta
   pasar la prueba completa en Neon. Para volver al acceso de Supabase en
   un despliegue de pruebas, retira las tres variables de Auth0 de ese
   entorno (frontend y API), conserva las de Supabase y vuelve a desplegar.
   La migración de identidades no modifica las identidades anteriores.

## Siguiente tramo de la migración

1. **Validar el portal.** Comprueba la sesión del doctor, la publicación
   pública, los turnos en horario de la clínica, los cierres, la reserva
   simultánea y la confirmación/cancelación. Prueba el envío de correo con
   un destinatario ficticio. No uses ambas agendas para citas reales.
2. **Comprobar expedientes en la rama de pruebas.** Prueba los roles con
   cuentas distintas, dos sesiones editando el mismo borrador y la descarga
   autenticada. Verifica respaldos y restauración antes de datos reales.
3. **Validar Auth0 y retirar Supabase.** Conserva activo el entorno
   anterior hasta vincular y probar las cuentas en el nuevo. No retirar
   ningún módulo mientras su reemplazo no pase pruebas.

## Estado y auditoría

- El código de la entrega se importó sin `.env`, `dist` ni `node_modules`.
  Se conserva pnpm como único gestor del repositorio. El acceso inicial del
  panel ya no ejecuta consultas de Supabase dentro de su callback de sesión.
- La agenda nueva, el contenido público, el catálogo y las rutas clínicas
  de esta fase usan Neon cuando se habilitan. La vista anterior puede
  conservarse durante las pruebas: **los datos no se sincronizan**.
  No activar la reserva pública nueva antes de probar el cambio.
- El modo Auth0 usa la membresía activa de Neon para autorizar al
  personal. Supabase Auth permanece disponible para el modo anterior.
  El corte final depende de las pruebas de extremo a extremo en el
  despliegue real.

Verificación: `pnpm exec tsc --noEmit`, `pnpm test` y `pnpm build`.
