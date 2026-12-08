# DEC-043 — Despliegue continuo en Railway desde el CI

**Fecha:** 2026-12-07 · **Tipo:** Obligatoria · **ADR:** —

## Contexto

El proyecto no tenía despliegue: solo el CI ([DEC-030](DEC-030-ci-health-check.md)). Se evaluó Supabase, pero es PostgreSQL y no ejecuta procesos de Node (Socket.IO, `node-cron` y Web Push necesitan un proceso siempre encendido), y Render solo ofrece PostgreSQL administrado. Railway ejecuta Node de forma continua y ofrece MySQL real en la red privada del proyecto. Además, en producción el servidor exigía un `server/.env` en disco, y en una plataforma así las variables llegan por el entorno.

## Decisión

- **Un solo servicio** en Railway con la API y la SPA: la imagen del `Dockerfile` de la raíz compila el cliente y Express lo sirve (mismo dominio: las cookies `sameSite: "strict"` funcionan y no hace falta CORS). La BD es el servicio MySQL de Railway, por la red privada.
- **El despliegue sale del CI** (`.github/workflows/ci.yml`, job `deploy`): solo en un push a `main` y solo si pasan los jobs de BD, servidor y cliente. Sube el código con el CLI de Railway (versión fija), con proyecto, entorno y servicio explícitos. Railway no se conecta al repositorio por su cuenta: el único camino a producción es el CI.
- **Migraciones en el pre-deploy** (`railway.json`: `npm run db:setup`): aplica solo las pendientes, registradas con su huella, y corre el seed, que es idempotente. Si una migración falla, el despliegue se detiene y sigue la versión anterior. **El respaldo previo que pide [DEC-035](DEC-035-ci-migraciones-prisma.md) lo dan los respaldos programados del volumen de MySQL en Railway**, que se activan antes de cargar datos reales. Antes de un cambio de esquema riesgoso, además, un respaldo manual.
- **Cambio de versión solo con `/api/app/health` en 200**. Si no responde, Railway mantiene la versión anterior.
- **Producción lee las variables del entorno del proceso.** `server/.env` es opcional y nunca se genera (`server/src/bootstrap/loadEnv.js`). Lo que falte lo rechaza `env.config.js` al arrancar.
- **`.railwayignore` y `.dockerignore`** dejan fuera `docs/` (datos reales de clientes y compras), `engineering/`, el grafo y los secretos.

## Descartado

- **Supabase:** PostgreSQL (habría que reescribir las 42 migraciones, el SQL directo, los bloqueos y la traducción de errores) y sin proceso de Node.
- **Render:** sin MySQL administrado; con el front como sitio aparte, las cookies `strict` no viajan entre subdominios de `onrender.com`.
- **El despliegue automático de Railway desde GitHub ("Wait for CI"):** funciona, pero deja el despliegue fuera del workflow versionado.
- **Railpack (detección automática):** la raíz tiene un `postinstall` que corre `npm install` en las dos carpetas. El `Dockerfile` hace la instalación explícita y reproducible.

## Qué implica

- Una migración tiene que poder convivir con la versión anterior del código durante el cambio. Eliminar una columna sigue siendo en dos despliegues (DEC-035).
- Una variable de entorno nueva del servidor se agrega en `server/.env.template` y **también en las variables del servicio en Railway**, antes del push que la usa.
- Una variable `VITE_*` nueva va en el `Dockerfile` (etapa del cliente).
- Para desplegar, push a `main` con el CI en verde. No hay despliegue a mano desde una máquina.

## Dónde

`Dockerfile`, `.dockerignore`, `.railwayignore`, `railway.json`, `.github/workflows/ci.yml` (job `deploy`), `server/src/bootstrap/loadEnv.js`. Paso a paso de la primera puesta en marcha: [`STACK.md`](../STACK.md), "Despliegue en Railway".
