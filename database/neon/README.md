# Soft-Dental: arranque de Neon

El proyecto inicia desde cero: **no exportes datos de Supabase ni ejecutes sus
migraciones en Neon**. Esta primera fase instala el esquema de agenda; no
conecta la aplicación ni da acceso a un rol de ejecución.

## En Neon

1. Abre el proyecto de Neon. En **Branches → Create branch**, crea `axial-dev`
   si aún no existe, a partir de una rama sin datos reales.
2. En **SQL Editor**, selecciona `axial-dev` y la base `neondb`. Usa el rol
   propietario solo para ejecutar una vez el contenido de `001_core.sql`.
   Instala `btree_gist` y crea el esquema `soft_dental`.
3. Ejecuta `smoke.sql` en la misma rama. Verifica que se acepten citas
   consecutivas, se rechacen traslapes y referencias a otra clínica, y una
   cancelación libere su turno. El script revierte sus datos ficticios.

No copies la contraseña al chat, al repositorio, a una variable `VITE_*` ni a
los archivos SQL. La futura API usará una cuenta separada con permisos
limitados y una conexión privada `DATABASE_URL`, no `neondb_owner`.

## Alcance y pasos pendientes

- La zona inicial es `America/Mexico_City`; confírmala antes de configurar
  horarios. Las horas semanales se guardan en hora local y las citas en
  instantes con zona (`timestamptz`). No se presuponen horarios de atención.
- La exclusión impide traslapes para una sola agenda por clínica, incluso con
  escrituras concurrentes. No valida por sí sola los horarios de consulta ni
  los cierres. Eso deberá verificarse al crear o reprogramar cada cita.
- Antes de conectar los formularios, implementar autenticación, autorización
  por rol, permisos limitados de base, API y auditoría de cambios. Al migrar
  expedientes, odontograma, cotizador y archivos, incorporar sus esquemas y
  almacenamiento privado. Después conectar Resend desde el servidor.
- No usar datos reales hasta verificar permisos, concurrencia, respaldos y
  restauración en un entorno de prueba. La vista previa actual sigue usando
  su integración original; instalar este SQL no la cambia.
