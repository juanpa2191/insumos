# Imagen de producción (DEC-043): un solo servicio con la API y la SPA, como en STACK.md
# ("Despliegue de referencia"). Railway la construye con `railway up` desde el CD.
#
# Estructura dentro de la imagen, la misma que en el repositorio:
#   /app/server        API (node server.js)
#   /app/database      bdtemplate.sql y migraciones (las aplica el pre-deploy: npm run db:setup)
#   /app/client/dist   build de la SPA, que sirve Express (server/app.js)

# Versión de Node: la del campo "volta" de server/package.json y client/package.json.
ARG NODE_IMAGE=node:24.21.0-bookworm-slim

# ---- Cliente: build de la SPA ----
FROM ${NODE_IMAGE} AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
# Las que el build lee (client/.env.template). No son secretos.
ENV VITE_APP_BASE_NAME=/ \
    VITE_API_URL=/api
RUN npm run build

# ---- Servidor ----
FROM ${NODE_IMAGE}
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# production desde aquí: loadEnv nunca genera server/.env dentro de la imagen.
ENV NODE_ENV=production
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
# Lo que `prisma generate` (postinstall) necesita: la config, el schema y loadEnv.js, que la config importa.
COPY server/prisma.config.js ./
COPY server/prisma/schema.prisma ./prisma/
COPY server/src/bootstrap/loadEnv.js ./src/bootstrap/
# --include=dev: el CLI de Prisma (dependencia de desarrollo) corre `prisma generate` en el
# postinstall. prisma.config.js lee DATABASE_URL; generate no se conecta, basta un valor de relleno.
RUN DATABASE_URL=mysql://build:build@localhost:3306/build npm ci --include=dev --no-audit --no-fund \
 && npm cache clean --force \
 # Lector de facturas (DEC-044): onnxruntime-node trae binarios de todas las plataformas; la imagen es Linux.
 && rm -rf node_modules/onnxruntime-node/bin/napi-v6/win32 node_modules/onnxruntime-node/bin/napi-v6/darwin

COPY server/ ./
COPY database/ /app/database/
COPY --from=client /app/client/dist /app/client/dist

# Sin root. logs/ es efímero: los logs se leen en la consola de Railway.
RUN mkdir -p logs && chown -R node:node logs
USER node

EXPOSE 4000
CMD ["node", "server.js"]
