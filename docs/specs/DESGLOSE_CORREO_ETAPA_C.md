# Desglose en tareas: correo, etapa C (recuperar la contraseña)

**Propuesta aprobada:** [`SPEC_NOTIFICACIONES.md`](SPEC_NOTIFICACIONES.md) (2026-12-02), "Recuperar contraseña (etapa C)", que remite a [DEC-004](../../engineering/decisiones/DEC-004-recuperacion-contrasena.md) tal como está decidida.
**Pedido del usuario (2026-12-02):** "sí, sigue con la etapa C".
**Clasificación:** seguridad (autenticación). Toca BD (tabla transitoria), servidor (`auth/`, dos endpoints públicos) y cliente (pantalla pública). Reglas: [ADR-0001](../../engineering/adr/0001-seguridad-autenticacion.md) decisiones 7 y 8, DEC-003, DEC-004, [`anti-patterns/SECURITY.md`](../../engineering/anti-patterns/SECURITY.md) "Recuperación de contraseña: fuga y enumeración".
**Estado:** implementado (fichas C1–C5, 2026-12-02). Tests unitarios, lint, build y prueba en vivo por API en modo vista previa (misma respuesta y tiempo con y sin cuenta, 5 intentos y el sexto rechazado con el código correcto, pausa de 60 s, restaurar cierra la sesión abierta, el código no se reusa; el caso exitoso con un usuario temporal, eliminado al final). Prueba en el navegador a 360/390 px (2026-12-02): el flujo completo con un usuario temporal (pedir, código, contraseña nueva, vuelve al login con el aviso, entra con la nueva), validaciones, el 429 de "demasiados intentos" y el de "demasiadas solicitudes de código". Además: `AuthCard` (marco común del login y la recuperación) y `utils/passwordRules.js` (reglas de contraseña nueva compartidas con el cambio de la propia).

## Lo que ya decide DEC-004 (no se rediscute)

Código de 6 dígitos con `crypto.randomInt`, 15 minutos; en la BD solo su HMAC-SHA256 ligado al usuario con clave derivada de `JWT_SECRET`; 5 intentos descontados antes de comparar y de forma atómica; uno vigente por usuario (`UNIQUE(use_id)`, upsert); respuesta idéntica exista o no el correo, con piso de 300 ms y envío desacoplado; restaurar levanta el bloqueo de login y cierra todas las sesiones; `*_by` en `NULL`.

## Decisiones del planificador

| # | Decisión | Por qué |
| --- | --- | --- |
| P1 | Tabla `tbl_password_resets` (prefijo `pwr`, libre: verificado) con las cuatro columnas de un registro transitorio (DATABASE_STANDARD, "Tablas exentas") | DEC-004 |
| P2 | **Contar el intento y comparar van en pasos separados**: una transacción corta descuenta el intento (`updateMany` con `pwr_attempts < 5` y sin vencer) y se confirma; después se compara. Si la comparación fallara dentro de la misma transacción, el `throw` desharía el descuento | DEC-004, "descontados antes de comparar" |
| P3 | **Un solo mensaje de error** para correo inexistente, sin código, código vencido, intentos agotados o código incorrecto: "El código no es válido o venció. Revisa el código o pide uno nuevo." | Si "código incorrecto" se distinguiera de "no hay código", pedir un código y probarlo revelaría si la cuenta existe (ADR-0001, decisión 7) |
| P4 | **Límite propio por IP para pedir códigos**: 5 por 15 minutos, contando todas las peticiones. `authRateLimit` cuenta solo los fallos y "olvidé" siempre responde 200: sin este límite se podría inundar de correos a un usuario. Además, **una pausa de 60 s por usuario**: si su código vigente se creó hace menos, no se genera otro ni se envía (en silencio, misma respuesta) | Abuso: bombardeo de correos |
| P5 | `reset_password` usa `authRateLimit` (cuenta los 400): 10 fallos por IP cada 15 minutos, además de los 5 por código | DEC-003 |
| P6 | Solo usuarios **activos** reciben código. Uno bloqueado por intentos sí (restaurar levanta el bloqueo); uno inactivo o eliminado no, con la misma respuesta | DEC-004 |
| P7 | El correo del código se envía con `sendMail` **directo**, después del commit y sin esperar (`setImmediate`): no pasa por la bandeja (guardaría el código en claro, DEC-041). Sin reintento; el fallo va al log | DEC-041, "Descartado" |
| P8 | Restaurar **no inicia sesión**: responde "Contraseña restablecida. Ya puedes iniciar sesión." y el cliente vuelve al login con el correo escrito | Menos superficie; el login ya tiene sus controles |
| P9 | Al restaurar: `use_password`, `use_update_by = NULL` (acción sin sesión, DEC-004), borra el código y `tbl_login_attempts`, cierra todas las sesiones. Bitácora: `RECUPERACION_SOLICITADA` (solicitud, con el usuario si existe), `RECUPERACION_FALLIDA` (intento inválido, con el motivo real solo en la bitácora), `CONTRASENA_RESTABLECIDA` y `SESION_REVOCADA` | ADR-0002 |
| P10 | Job `passwordResetCleanup` cada hora: borra los códigos vencidos hace más de un día | Registro transitorio: se borra físicamente |
| P11 | Remitente visible en el correo: el nombre comercial de Parámetros (`COMPANY_TRADE_NAME`), o `APP_NAME` si falta | Sin texto fijo de otra empresa |
| P12 | Rutas del cliente bajo `AuthenticationRoutes` (públicas, `MinimalLayout`): `/forgot-password`. Una sola pantalla en dos pasos (correo → código y contraseña nueva), con "Ya tengo un código" | Sin carpeta ni área nueva: `views/pages/authentication/` ya existe |
| P13 | Sin `Idempotency-Key`: son públicos y sin autor; repetir "olvidé" está cubierto por P4, y repetir "restaurar" con el mismo código falla porque el código se borra | DEC-016 aplica a creaciones con autor |

## Fichas

### C1. Migración `0035_create_password_resets.sql`

| Columna | Tipo |
| --- | --- |
| `pwr_id` | int AI PK |
| `use_id` | int NOT NULL, `UNIQUE uq_password_resets_user`, FK a `tbl_users` |
| `pwr_code_hash` | char(64) NOT NULL |
| `pwr_expires_at` | datetime NOT NULL |
| `pwr_attempts` | tinyint NOT NULL DEFAULT 0, CHECK 0–5 |
| `pwr_create_by`, `pwr_create_at`, `pwr_update_by`, `pwr_update_at` | estándar (siempre `NULL` los `_by`), FK a `tbl_users` |

Índice `idx_password_resets_expires` (`pwr_expires_at`) para la limpieza. `uq_password_resets_user` en `auth.uniques.js` (interno). `db pull`, renombrar relaciones (`PasswordResetCreatedBy`…), `prisma.mock.js`.

### C2. `common/utils/resetCode.utils.js`

`generateResetCode()` (6 dígitos con ceros), `hashResetCode(useId, code)` (HMAC-SHA256 con clave `HMAC(JWT_SECRET, "password-reset")`), `sameResetHash(a, b)` (`timingSafeEqual`). `RESET_CODE_TTL_MS = 15 min`, `MAX_RESET_ATTEMPTS = 5`, `RESET_RESEND_COOLDOWN_MS = 60 s`, `RESET_MIN_RESPONSE_MS = 300`.
**Test:** formato, hash distinto por usuario y por código, comparación.

### C3. Service, correo, validación y rutas (`modules/auth/`)

- `resetCodeEmail.js`: `renderResetCodeEmail({ code, companyName })` → `{ subject, html, text }`.
- `auth.service.js`: `forgotPassword({ email, ip, now })` y `resetPassword({ email, code, newPassword, ip, now })` según P2–P9.
- `auth.validation.js`: `forgotPasswordSchema` (`emailRule`), `resetPasswordSchema` (`emailRule`, `code` 6 dígitos, `passwordRule("newPassword")`).
- `rateLimit.middleware.js`: `passwordResetRequestRateLimit` (P4).
- Rutas públicas `POST /api/auth/forgot_password` y `POST /api/auth/reset_password`. Controllers que no escriben cookies.
- `audit.service.js`: `PASSWORD_RESET_REQUESTED`, `PASSWORD_RESET_FAILED`, `PASSWORD_RESET`.
- `cron/index.js`: job `passwordResetCleanup` (P10, `CRON_PASSWORD_RESET_CLEANUP`).
- **Test** `test/modules/auth/passwordReset.test.js`: misma respuesta con y sin cuenta; inactivo no recibe; pausa de 60 s; el intento se descuenta aunque el código falle; agotado/vencido/incorrecto/inexistente → mismo 400; éxito → contraseña, borra código y bloqueo, cierra sesiones, `use_update_by` NULL.

### C4. Cliente

- `authApi.js`: `forgotPasswordAPI(email)`, `resetPasswordAPI({ email, code, newPassword })`.
- `views/pages/authentication/ForgotPassword.jsx` con la tarjeta del login; ruta `forgot-password` en `AuthenticationRoutes.jsx`; enlace "¿Olvidaste tu contraseña?" en `Login.jsx`. Al terminar, `navigate('/login', { state: { email } })` y el login precarga el correo.
- **Verificación:** lint, build, navegador a 360/390 px.

### C5. Prueba en vivo y documentación

- En vivo por API: correo inexistente y existente responden igual (cuerpo y tiempo aproximado); el `.eml` del código en `server/logs/mail/`; código incorrecto ×5 y el sexto rechazado aun con el código correcto; pedir otro invalida el anterior; restaurar cierra la sesión abierta.
- DEC-004 (Dónde), `PROJECT_STATE`, deuda (cierra la fila de recuperación), ARCHITECTURE (módulo `auth/` sin "al agregar"), STACK (variable `CRON_PASSWORD_RESET_CLEANUP`).
