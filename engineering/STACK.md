# Stack técnico

Con qué se construye y cómo se organiza el código. Las reglas de cada capa están en [`standards/`](standards/README.md); aquí va el inventario. Versiones instaladas en esta plantilla (2026-12). Las marcadas *(al agregar)* son del sistema de referencia y todavía no están instaladas: se agregan cuando un módulo las necesite.

## Lenguajes

| Dónde | Lenguaje | Módulos |
| --- | --- | --- |
| Servidor | JavaScript (Node 24), **ESM** (`"type": "module"`) | `import`/`export`, sin TypeScript |
| Cliente | JavaScript + JSX (React) | ESM vía Vite |
| Base de datos | SQL de MySQL 8.0 o superior | Migraciones `.sql` numeradas |
| CI | YAML de GitHub Actions + scripts Node (`.mjs`) sin dependencias | — |

Código, tablas, rutas y nombres técnicos **en inglés**; todo lo que ve el usuario (mensajes, etiquetas, errores de negocio) **en español** ([DEC-017](decisiones/DEC-017-areas-idioma-nombres.md)). La documentación de `engineering/` va en español.

## Versiones y gestor de paquetes

| Pieza | Versión de referencia |
| --- | --- |
| Node | 24 LTS, fijada con Volta en el `package.json` de cada proyecto (`"volta": { "node": "24.21.0" }`; `engines` admite desde 20.19) |
| Gestor de paquetes | **npm** con `package-lock.json` versionado; se instala con `npm ci` ([DEC-030](decisiones/DEC-030-ci-health-check.md)). Los scripts de instalación que npm 11 bloquea se aprueban por versión en `allowScripts` del `package.json` (Prisma en el servidor, esbuild en el cliente) |
| MySQL | 8.0 o superior (probado con 26.7), colación única `utf8mb4_0900_ai_ci` |

### Servidor (`server/`)

| Necesidad | Paquete |
| --- | --- |
| HTTP | `express` 4 |
| Acceso a datos | `prisma` / `@prisma/client` 7 con `@prisma/adapter-mariadb` + `mariadb` (único acceso a la BD, [DEC-001](decisiones/DEC-001-prisma-acceso-unico.md)). Generador `prisma-client-js` (JavaScript): el generador `prisma-client` de Prisma 7 produce solo TypeScript |
| Validación de entrada | `express-validator` 7 |
| Sesión | `jsonwebtoken` 9 + cookies (`cookie-parser`) |
| Contraseñas | `bcryptjs` 3 (JavaScript puro, mismos hashes que `bcrypt`, sin compilación nativa al instalar) |
| Endurecimiento | `helmet` 7, `express-rate-limit` 7, `compression` |
| Logs | `winston` 3 (archivo + consola) |
| Entorno | `dotenv` (`src/bootstrap/loadEnv.js`) |
| Tiempo real | `socket.io` 4 (`socket.js`, `common/services/realtime.service.js`) |
| Correo | `nodemailer` 10 (`common/services/mail.service.js`, bandeja de salida, DEC-041) |
| Tareas programadas | `node-cron` 4 (`src/cron/index.js`) |
| Notificaciones push | `web-push` 4 (ESM; `common/services/push.service.js`) |
| Reportes | `exceljs` 4, `pdfkit` 0.21 (`common/services/export.service.js`, DEC-027) |
| Lectura de facturas por foto | `onnxruntime-node` 1.31.1 y `sharp` 0.35.6, versiones exactas; modelos PaddleOCR en `purchasing/purchases/invoiceReader/models/`, en un proceso aparte (`ocrRunner.js`, una foto a la vez, 120 s, se cierra tras 10 min sin uso). La imagen Docker borra los binarios de Windows y macOS (DEC-044) |
| Fechas | `Date` nativo en UTC; `dayjs` *(al agregar)* |
| Ids | `crypto.randomUUID` de Node; `uuid` 11 instalado |
| Tests | `jest` 29 (ESM con `--experimental-vm-modules`), `supertest` opcional *(al agregar)* |
| Lint | `eslint` 9 + `@eslint/js` recommended + `eslint-plugin-sonarjs` 4 (advertencias) |
| Procesos | Contenedor en Railway (`Dockerfile`, `railway.json`, [DEC-043](decisiones/DEC-043-despliegue-railway.md)) |

### Cliente (`client/`)

| Necesidad | Paquete |
| --- | --- |
| UI | `react` 19, `react-dom` 19 |
| Build | `vite` 7 |
| Componentes | `@mui/material` 7 + `@mui/icons-material` 7 con el diseño de **Dandelion Pro** migrado ([DEC-038](decisiones/DEC-038-dandelion-base-visual.md)); `@mui/x-date-pickers` 8 con `AdapterDateFns` y `es` (calendarios de `ui-component/forms`) |
| Fuente | `@fontsource/open-sans` (local, sin Google Fonts) |
| Rutas | `react-router` / `react-router-dom` 7 (`createBrowserRouter`) |
| HTTP | `axios`, una sola instancia (`api/services/httpCliente.js`) |
| Formularios | `react-hook-form` 7 |
| Avisos | `react-toastify` 11 |
| Tiempo real | `socket.io-client` 4 (`contexts/SocketContext.jsx`); `ws` fijado a 8.23.1 con `overrides` (la de `engine.io-client` tiene un aviso alto de `npm audit`) |
| Gráficos | `react-apexcharts` 2 + `apexcharts` 8 (tablero del inicio, [SPEC_TABLERO](../docs/specs/SPEC_TABLERO.md)). Se carga aparte, después de las cifras (`React.lazy` en `views/dashboard/components/BarChart.jsx`); los colores salen de `hooks/useSchemePalette.js` |
| Fechas | `date-fns` 4 |
| Códigos de barras | `@zxing/browser` 0.2 + `@zxing/library` 0.23: lectura con la cámara (EAN, UPC, Code 128, DataMatrix, QR). Se carga solo al abrir la cámara ([SPEC_COMPRAS](../docs/specs/SPEC_COMPRAS.md)); el iPhone no lee códigos de forma nativa en el navegador |
| PWA | `vite-plugin-pwa` 1 (desarrollo; Workbox `generateSW`): manifest y `sw.js` en el build, solo la cáscara en caché ([DEC-042](decisiones/DEC-042-pwa-solo-cascara.md)); íconos en `public/images/` generados una vez desde `logo.svg` con `npx @vite-pwa/assets-generator --preset minimal-2023` |
| Lint y formato | `eslint` 9 (flat config) + `eslint-plugin-react`, `eslint-plugin-react-hooks`, `eslint-plugin-sonarjs`, `prettier` 3 |

No se agrega una dependencia nueva sin motivo escrito en la propuesta de cambio. Antes de sumar una librería, verificar que no la cubra ya lo instalado (por ejemplo, `Prisma.Decimal` ya es `decimal.js`, [DEC-024](decisiones/DEC-024-aritmetica-monetaria.md)).

## Estructura del repositorio

```text
<repo>/
├── README.md                   cómo arrancar la plantilla
├── CLAUDE.md, AGENTS.md        puntos de entrada para agentes (solo apuntan a engineering/)
├── package.json                atajos opcionales (instalar y correr los dos proyectos); sin dependencias
├── .github/                    CI (workflows/ci.yml) y sus scripts
├── engineering/                este sistema de ingeniería
├── docs/                       backlog, specs en borrador (no son reglas)
├── database/
│   ├── bdtemplate.sql          schema base congelado
│   └── migrations/NNNN_*.sql   cambios numerados
├── server/                     proyecto Node independiente
└── client/                     proyecto Node independiente
```

Cliente y servidor son proyectos separados, cada uno con su `package.json` y su `package-lock.json`. Se arrancan por separado (`npm run dev` en cada uno) o juntos desde la raíz.

### Servidor

```text
server/
├── app.js                      pipeline global de Express (DEC-011)
├── server.js                   arranque: aprovisiona la BD en desarrollo, verifica catálogos, HTTP
├── socket.js                   Socket.IO sobre el mismo HTTP: handshake con la cookie, salas, barrido
├── prisma.config.js            configuración del CLI de Prisma 7 (lee DATABASE_URL)
├── eslint.config.js, jest.config.js
├── .env.template               versionado; .env se crea solo en el primer arranque de desarrollo
├── prisma/
│   ├── schema.prisma           por introspección (db pull), nunca prisma migrate
│   └── seed.js                 catálogos idempotentes y primer usuario (SEED_ADMIN_*)
├── scripts/dbSetup.js          npm run db:setup: aprovisiona y siembra a mano (DEC-037)
├── scripts/runJob.js           npm run job -- <nombre>: corre un proceso programado una vez
├── src/
│   ├── bootstrap/              loadEnv.js (crea/carga .env), dbProvision.js (DEC-037)
│   ├── modules/<área>/<módulo>/   *.routes.js · *.validation.js · *.controller.js · *.service.js · *.uniques.js
│   ├── modules/main.routes.js     monta todo bajo /api/<área>/<módulo>
│   ├── modules/main.uniques.js    reúne los UNIQUE de cada módulo (DEC-036)
│   ├── common/
│   │   ├── configs/            env, dbUrl, prismaClient, cors, logger
│   │   ├── constants/          permissions, status, uniqueConstraints
│   │   ├── middlewares/        authjwt, requirePermission, validate, error, rateLimit, httpLogger, sanitize
│   │   ├── services/           transaction, idempotency, audit, session, effectivePermissions, mail, emailOutbox,
│   │   │                       notification, realtime
│   │   └── utils/              pagination, validation, dbErrors, user, httpError
│   └── cron/                   index.js: registro de jobs (no corren en development ni test)
└── test/                       espejo 1:1 de src/ (nunca tests dentro de src/) + guardianes en test/common/
```

Al agregar Socket.IO, correo, tareas programadas o reportes, se crean `socket.js`, `services/mailerService.js`, `src/cron/` y `services/export.service.js` como los describe [`ARCHITECTURE.md`](ARCHITECTURE.md).

### Cliente

```text
client/src/
├── api/services/httpCliente.js    instancia única de axios con interceptores
├── api/requests/<módulo>Api.js    una función por endpoint
├── config.js                      nombre de la app (VITE_APP_NAME), radios, anchos
├── contexts/                      AuthContext, ConfirmContext (PascalCase)
├── hooks/                         useAuth, useCanDo, useServerList, useListFilters, useConfirm (camelCase)
├── layout/                        MainLayout (Header, Sidebar, MenuList, Decoration), MinimalLayout
├── routes/                        MainRoutes.jsx, AuthenticationRoutes.jsx, PrivateRoute, RequirePermission, ErrorBoundary
├── themes/                        palette.js (Mint de Dandelion, claro y oscuro), overrides, brandGradient
├── ui-component/                  cards/ (MainCard, SubCard) y extended/ (DataTable, BaseDialog, StatusTabs…)
├── utils/                         constants.js, formatDate.js, idempotency.js
├── services/ToastService.js       showSuccess / showError
└── views/<área>/<módulo>/         <X>Page.jsx + components/<X>Dialog.jsx
```

Imports absolutos desde `src` (`paths` de `jsconfig.json` para el editor y el alias de `vite.config.js` para el build; `baseUrl` no se usa porque TypeScript 6 lo marca obsoleto): `import MainCard from 'ui-component/cards/MainCard'`. Una carpeta nueva de primer nivel en `src/` se agrega a `SRC_ROOTS` de `vite.config.js` y a `paths` de `jsconfig.json`.

## Comandos

### Servidor

```text
npm ci                  instalar exactamente lo del lock (corre prisma generate)
npm run dev             nodemon server.js; en desarrollo aprovisiona la BD y corre el seed (DEC-037)
npm start               node server.js
npm test                jest (unitarios con mocks, sin BD)
npm run lint            eslint . (el CI lo exige)
npm run lint:fix
npx prisma db pull      después de aplicar una migración
npx prisma generate
npx prisma validate
npm run db:seed         catálogos idempotentes (páginas, permisos, estados)
npm run db:setup        bdtemplate.sql + migraciones pendientes + seed, a mano
npm run job -- <nombre> corre un proceso programado una vez (emailOutbox)
```

### Cliente

```text
npm ci
npm run dev             Vite (puerto 3000); /api pasa por el proxy al servidor (4000)
npm run build           incluye sw.js y manifest.webmanifest (PWA)
npm run preview         sirve el build en el puerto 3001, con service worker y el mismo proxy a /api y /socket.io
npm run lint
npm run prettier
```

### Probar la PWA

En `npm run dev` no hay service worker ([DEC-042](decisiones/DEC-042-pwa-solo-cascara.md)): se prueba el build con `npm run build && npm run preview`, en `http://localhost:3001` (otro puerto que dev, para que el service worker del build no quede registrado en el origen de desarrollo). El service worker solo funciona en HTTPS o en `localhost`.

- **En el PC:** DevTools → Application → Manifest, Service workers (casilla Offline, Update on reload), Cache storage (no debe haber nada de `/api`); Lighthouse.
- **Android por USB:** `chrome://inspect` → Port forwarding `3001` → `localhost:3001`; en el teléfono se abre `localhost:3001` y se instala.
- **iPhone o por la red local:** necesitan HTTPS (certificado local con `mkcert` o un túnel); una IP como `192.168.x.x` no cuenta como segura.

## Variables de entorno

Cada proyecto tiene un `.env.template` versionado y un `.env` local que no se versiona.

### Servidor

| Variable | Uso | Nota |
| --- | --- | --- |
| `DATABASE_URL` | Conexión de Prisma y del aprovisionamiento | Única fuente de conexión. MySQL 8+ sin TLS: `?allowPublicKeyRetrieval=true`; con TLS: `?ssl=true` |
| `DB_AUTO_SETUP` | Aprovisionar la BD al arrancar | `true` por defecto fuera de producción; nunca corre en producción (DEC-037) |
| `DB_CONNECTION_LIMIT` | Tamaño del pool del adapter | `10` |
| `JWT_SECRET` | Firma del access token y clave del HMAC de recuperación | **Sin fallback**: el servidor no arranca si falta o tiene menos de 32 caracteres. Se genera solo en el primer arranque de desarrollo |
| `JWT_EXPIRES_IN` | Vida del access token | `15m` |
| `JWT_REFRESH_EXPIRES_IN` | Vida del refresh token | `7d`; un valor inválido hace fallar el arranque |
| `PORT`, `APP_NAME` | Puerto de la API; nombre del servicio en el health check (`<APP_NAME>-api`) | `4000`, `insumos-medicos` |
| `CORS_ORIGINS` | Orígenes permitidos, separados por coma | `http://localhost:3000` |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME`, `SEED_ADMIN_LASTNAME` | Primer usuario (perfil Administrador) si `tbl_users` está vacía | La contraseña se genera sola en el primer arranque de desarrollo |
| `LOG_LEVEL` | Nivel de Winston | `http` en desarrollo, `info` en producción |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Cuenta SMTP de `nodemailer` (DEC-041) | Sin `SMTP_HOST`: modo vista previa, los correos se guardan en `server/logs/mail/` y no salen. Con `SMTP_HOST`, `MAIL_FROM` es obligatorio. `SMTP_PORT` 465 por defecto (`SMTP_SECURE` true) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Claves de Web Push (desglose F de notificaciones) | En desarrollo se generan solas si faltan. En producción se crean una vez con `npx web-push generate-vapid-keys` y no se cambian; `VAPID_SUBJECT` (`mailto:` o `https://`, nunca localhost) es obligatorio con las claves. Sin claves, el push queda apagado; una sola, el servidor no arranca |
| `INVOICE_MAIL_USER`, `INVOICE_MAIL_PASSWORD`, `INVOICE_MAIL_HOST`, `INVOICE_MAIL_PORT` | Buzón de facturas de proveedores (DEC-045) | Sin usuario y contraseña la función queda apagada; con uno solo de los dos, el arranque falla. La contraseña es una **de aplicación** de Google. `imap.gmail.com` y `993` por defecto |
| `NODE_ENV` | `production` en el despliegue | Oculta stacks y mensajes no clasificados; desactiva el aprovisionamiento |
| `CRON_<JOB>` | Horario de cada tarea programada, en UTC | Una variable por job, con valor por defecto en el código: `CRON_EMAIL_OUTBOX` (`*/5 * * * *`), `CRON_PASSWORD_RESET_CLEANUP` (`17 * * * *`), `CRON_NOTIFICATION_CLEANUP` (`30 12 * * *`), `CRON_LOT_EXPIRY` (`0 12 * * *`), `CRON_INVOICE_MAIL` (`*/10 * * * *`). Un horario inválido hace fallar el arranque |

### Cliente

Sin `client/.env`, el cliente usa los valores por defecto de `.env.template`.

| Variable | Uso |
| --- | --- |
| `VITE_API_URL` | Base de la API: `/api` (misma origen; en desarrollo la atiende el proxy de Vite) |
| `VITE_API_PROXY` | Destino del proxy de desarrollo (`http://localhost:4000`) |
| `VITE_APP_NAME` | Nombre en el sidebar, el login y el título de la pestaña |
| `VITE_APP_BASE_NAME` | Base pública si la SPA no se sirve en `/` |

## Estilo

| | Servidor | Cliente |
| --- | --- | --- |
| Formato | Sin Prettier (no se reformatea el código existente) | Prettier: comillas simples, sin comas finales, 2 espacios, `printWidth` 140, LF |
| Lint | ESLint recommended; `_` o `...resto` para descartar a propósito | ESLint flat config (React + Prettier) |
| Code smells | `eslint-plugin-sonarjs` como advertencias ([DEC-034](decisiones/DEC-034-code-smells-sonarjs.md)) | Igual |
| Nombres de archivo | camelCase con sufijo de capa (`users.service.js`, `money.utils.js`) | Componentes, páginas y contextos en PascalCase; hooks, utils y API en camelCase ([DEC-031](decisiones/DEC-031-mayusculas-nombres-archivo.md)) |

## Despliegue

En **Railway**, desde el CI ([DEC-043](decisiones/DEC-043-despliegue-railway.md)): un push a `main` con el CI en verde construye el `Dockerfile` (API + SPA), aplica las migraciones pendientes (`railway.json`, pre-deploy `npm run db:setup`) y cambia de versión solo si `/api/app/health` responde 200.

- Un solo servicio de Node con la API y la SPA (mismo dominio: cookies `strict`, sin CORS) y un servicio MySQL de Railway por la red privada.
- Railway da el dominio con **HTTPS**, obligatorio para instalar la PWA, recibir push y usar la cámara.
- En producción nunca se corre `prisma db pull` ni `prisma migrate`. Las migraciones las aplica el pre-deploy; el respaldo previo son los respaldos del volumen de MySQL.
- `TZ` sin definir: el contenedor corre en UTC (pendiente en `PROJECT_STATE.md`; la BD siempre en UTC, [DEC-009](decisiones/DEC-009-zona-horaria-utc.md)).
- `server/logs/` no persiste entre despliegues: los logs se leen en la consola de Railway.

### Primera puesta en marcha (una sola vez)

**1. Proyecto en Railway** (railway.com):

1. *New Project* → *Empty project*. Llamarlo, por ejemplo, `insumos-medicos`.
2. En el lienzo: *Create* → *Database* → **MySQL**. Railway crea el servicio `MySQL` con su volumen.
3. *Create* → **Empty Service**. Llamarlo `app`. **No conectarle el repositorio de GitHub**: el único camino a producción es el CI.
4. En el servicio `MySQL`: activar los respaldos programados del volumen (pestaña *Backups*) si el plan lo permite. Es el respaldo previo de las migraciones (DEC-035).

**2. Variables del servicio `app`** (pestaña *Variables*):

| Variable | Valor |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | `${{MySQL.MYSQL_URL}}?allowPublicKeyRetrieval=true` (referencia al servicio MySQL por la red privada) |
| `JWT_SECRET` | Generado: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `APP_NAME` | `insumos-medicos` |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | Correo y contraseña (mínimo 8) del primer administrador. Solo se usan con la tabla de usuarios vacía |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | `npx web-push generate-vapid-keys` en `server/`. **No cambiarlas después**: anulan las suscripciones push |
| `VAPID_SUBJECT` | `mailto:<correo de la empresa>` |
| `SMTP_*`, `MAIL_FROM` | Cuando haya cuenta de correo. Sin ellas, enviar una cuenta de cobro responde 503 |
| `INVOICE_MAIL_USER` / `INVOICE_MAIL_PASSWORD` | Buzón exclusivo de facturas y su contraseña de aplicación. Sin ellas no llegan facturas por correo |

`PORT` la pone Railway. Las demás opcionales están en `server/.env.template`.

**3. Dominio:** servicio `app` → *Settings* → *Networking* → *Generate Domain*.

**4. Token y datos para GitHub:**

1. Railway → *Project Settings* → *Tokens* → crear un token del entorno `production`. Copiar el **token** y el **Project ID** (*Project Settings* → *General*).
2. GitHub → repositorio → *Settings* → *Environments* → *New environment* `production`:
   - Secreto `RAILWAY_TOKEN`: el token.
   - Variables `RAILWAY_PROJECT_ID` (el Project ID) y `RAILWAY_SERVICE` (`app`).

**5. Primer despliegue:** push a `main`. En *Actions* se ven los cuatro jobs; el de despliegue muestra el build de Railway. En Railway, pestaña *Deployments* del servicio `app`: el pre-deploy crea las tablas, carga los catálogos y crea el administrador. Luego abrir el dominio, entrar con el administrador, cambiar su contraseña y borrar `SEED_ADMIN_PASSWORD` de las variables.

**6. Datos:** la BD de producción empieza solo con los catálogos del seed. Los parámetros de la empresa, el logo, la firma y el QR se cargan desde la pantalla de parámetros.

### Cada cambio después

Push a `main` (o PR fusionado) → CI → despliegue. Si un job del CI falla, no se despliega. Si falla el build, una migración o el health check, sigue la versión anterior. Una variable de entorno nueva se agrega en Railway **antes** del push que la usa.
