# Variables de entorno en Vercel para PostgreSQL

Esta guía indica qué cambiar en Vercel al operar LUFA con PostgreSQL y Prisma.
Los valores sensibles se deben cargar desde el panel de Vercel como secretos; no
deben vivir en el repositorio ni en variables `NEXT_PUBLIC_*`.

## Cambios obligatorios

Configurar estas variables tanto en **Preview** como en **Production**, usando
valores independientes para cada entorno cuando corresponda:

| Variable | Preview | Production | Sensible | Nota |
| --- | --- | --- | --- | --- |
| `APP_ENV` | `development` | `production` | No | Entorno funcional de LUFA. No usar la clave antigua `environment` en configuraciones nuevas. |
| `NEXT_PUBLIC_APP_URL` | URL pública de Preview | `https://flag.lufa.com.uy` (o la URL final) | No | Única URL que se configura manualmente. Se expone al navegador. |
| `DATABASE_PROVIDER` | `postgres` | `postgres` | No | Selecciona Prisma como proveedor activo. |
| `DATABASE_URL` | Pooler transaccional de Preview | Pooler transaccional de Production | Sí | Conexión del runtime serverless. En Supabase usa el puerto `6543` y `pgbouncer=true`. |
| `DIRECT_URL` | Conexión de sesión de Preview | Conexión de sesión de Production | Sí | Preferida por Prisma CLI y los scripts de migración. En Supabase usa conexión directa si existe IPv6 o el pooler de sesión IPv4 en `5432`. |
| `JWT_SECRET` | Valor aleatorio propio | Valor aleatorio propio | Sí | Generar uno distinto por entorno con `openssl rand -base64 32`. |

No configurar `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`,
`POSTGRES_DB` ni `MONGODB_PORT` en Vercel: se usan únicamente para Docker local.

## URLs de Supabase

Para Vercel y otros runtimes serverless:

```dotenv
DATABASE_URL="postgresql://postgres.<project-ref>:<password-percent-encoded>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require&schema=public"
```

Para Prisma CLI y los scripts de migración:

```dotenv
DIRECT_URL="postgresql://postgres.<project-ref>:<password-percent-encoded>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require&schema=public"
```

Codificar una sola vez únicamente la contraseña, no la URL completa. En archivos
`.env` las comillas son sintaxis válida. En el campo **Value** de Vercel se debe
pegar solo la URL, sin comillas y sin el prefijo `DATABASE_URL=` o `DIRECT_URL=`.

## MongoDB durante la transición

`MONGODB_URI` **no es necesaria** para ejecutar la aplicación con
`DATABASE_PROVIDER=postgres`.

Mantenerla temporalmente en Preview y Production solo si se necesita una de estas
capacidades:

- rollback rápido cambiando temporalmente a `DATABASE_PROVIDER=mongodb`;
- scripts operativos que lean MongoDB desde ese entorno;
- validación de migración que se ejecute con credenciales de Vercel.

Una vez finalizada la ventana de rollback y retirados esos procesos, eliminar
`MONGODB_URI` de Vercel. La implementación Mongo sigue en el código, pero no
debe ser una dependencia de la operación normal PostgreSQL.

## Variables opcionales por funcionalidad

Agregar solo las que correspondan a funcionalidades habilitadas:

| Funcionalidad | Variables | Sensibles |
| --- | --- | --- |
| OTP con pepper propio | `OTP_SECRET` | Sí. Si falta, se usa `JWT_SECRET`; en producción se recomienda definirlo por separado. |
| Envío de email por SMTP | `MAIL_FROM`, `MAIL_PROVIDER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | `SMTP_USER` y `SMTP_PASS`. |
| Carga de imágenes | `BLOB_READ_WRITE_TOKEN` | Sí. |
| Endpoints cron | `CRON_SECRET` | Sí. Debe coincidir con el header `Authorization: Bearer …` de quien invoque el cron. |
| Importación desde Google Sheets | `GOOGLE_SHEETS_SPREADSHEET_ID`, `GOOGLE_SHEETS_TAB_NAME`, `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY` | `GOOGLE_PRIVATE_KEY`; las cuatro se requieren juntas. |
| Login de asistentes (MCP) | `MCP_RESOURCE_URL`, `LUFA_PUBLIC_APP_URL` (proyecto API) | No. URL exacta del servidor MCP y URL del portal donde se inicia sesión (la misma que `NEXT_PUBLIC_LUFA_URL`). Si falta alguna o no es `https`, el login queda deshabilitado. |
| Vercel Flags | `FLAGS`, `FLAGS_SECRET` | `FLAGS_SECRET`; preferir el aprovisionamiento automático de Vercel. |

`APP_URL` es un fallback de compatibilidad y `VERCEL_URL` es inyectada por
Vercel. No agregar ninguna de las dos en configuraciones nuevas:
usar siempre `NEXT_PUBLIC_APP_URL`.

### Correo saliente con Gmail y contraseña de aplicación

Es la opción más simple: no necesita proyecto en Google Cloud ni OAuth. Activar
la verificación en dos pasos en `lufaflag@gmail.com`, crear una
[contraseña de aplicación](https://myaccount.google.com/apppasswords) y
configurar en `lufa-api`:

| Variable | Valor |
| --- | --- |
| `MAIL_PROVIDER` | `gmail` |
| `MAIL_FROM` | `LUFA Flag <lufaflag@gmail.com>` |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_USER` | `lufaflag@gmail.com` |
| `SMTP_PASS` | La contraseña de aplicación, sin espacios, guardada como secreto |

La clave da acceso completo al correo de la cuenta: usar una cuenta dedicada.
Cambiar la contraseña de la cuenta la revoca. Los límites diarios y el bloqueo
del resumen semanal descritos abajo también aplican.

### Correo saliente con Gmail y OAuth

1. Habilitar Gmail API en un proyecto de Google Cloud. Configurar la pantalla
   de consentimiento OAuth y solicitar el permiso
   `https://www.googleapis.com/auth/gmail.send`.
2. Crear un cliente OAuth de tipo Web. Para obtener el token con
   [OAuth Playground](https://developers.google.com/oauthplayground/), registrar
   `https://developers.google.com/oauthplayground` como URI de redirección y
   seleccionar **Use your own OAuth credentials** en Playground.
3. Autorizar el permiso con `lufaflag@gmail.com` y canjear el código por tokens.
   Guardar el refresh token. Conviene crear el proyecto en
   [modo Personal](https://support.google.com/cloud/answer/13464323) si está
   disponible; si es externo, publicarlo: en **Testing**
   [el token vence a los siete días](https://developers.google.com/identity/protocols/oauth2#expiration).
   Cambiar la contraseña de la cuenta invalida el token.

En `lufa-api`, configurar las siguientes variables en el entorno que se va a desplegar.

| Variable | Valor |
| --- | --- |
| `MAIL_PROVIDER` | `gmail-api` |
| `MAIL_FROM` | `LUFA Flag <lufaflag@gmail.com>` |
| `GOOGLE_GMAIL_CLIENT_ID` | ID del cliente OAuth |
| `GOOGLE_GMAIL_CLIENT_SECRET` | Secreto del cliente OAuth, guardado como secreto en Vercel |
| `GOOGLE_GMAIL_REFRESH_TOKEN` | Refresh token de la cuenta, guardado como secreto en Vercel |

Después de guardar las variables, volver a desplegar la API y comprobar el
remitente y la recepción con una cuenta de prueba.

Para no arriesgar la cuenta, `EmailService` limita los envíos por día: 150
destinatarios de códigos (5 por persona) y 100 de avisos. El resumen semanal
está desactivado con Gmail. Para volver a activarlo hace falta un proveedor con
dominio propio, verificación de email y baja de la suscripción, y reponer su
cron en `apps/api/vercel.json`.

## Secuencia recomendada de despliegue

1. Crear o confirmar una instancia PostgreSQL exclusiva para Preview y otra para
   Production. No reutilizar la base productiva en Preview.
2. Cargar `DATABASE_URL`, `DIRECT_URL` y las demás variables obligatorias en
   Vercel. Limitar ambas al entorno y, para Preview, a la rama correspondiente.
3. Aplicar las migraciones Prisma contra la base correspondiente:

   ```bash
   npm run db:postgres:migrate
   ```

4. Ejecutar la migración de datos desde un entorno seguro con acceso a ambas
   bases. Primero dry-run y luego aplicación real:

   ```bash
   npm run db:migrate:mongo-to-postgres -- --source-db <origen>
   npm run db:migrate:mongo-to-postgres -- --source-db <origen> --apply
   ```

5. Desplegar Preview con `DATABASE_PROVIDER=postgres`, ejecutar pruebas
   funcionales y validar rankings, estadísticas y Live Match.
6. Repetir el proceso en Production durante una ventana controlada. Conservar
   `MONGODB_URI` mientras exista el plan de rollback.
7. Tras cerrar la ventana de rollback, retirar los secretos Mongo que ya no sean
   necesarios y revisar permisos de las credenciales restantes.

## Checklist de seguridad

- Marcar como secretos: `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `OTP_SECRET`,
  `SMTP_PASS`, `BLOB_READ_WRITE_TOKEN`, `CRON_SECRET`, `GOOGLE_PRIVATE_KEY`,
  `FLAGS_SECRET` y, si se conserva, `MONGODB_URI`.
- Usar secretos diferentes en Preview y Production.
- No usar secretos bajo el prefijo `NEXT_PUBLIC_`.
- Rotar `JWT_SECRET` y `OTP_SECRET` de manera coordinada: al rotarlos se
  invalidarán sesiones y OTPs en curso.
- Limitar `DATABASE_URL` y `DIRECT_URL` de Preview a una base sin datos
  productivos y con permisos mínimos.
