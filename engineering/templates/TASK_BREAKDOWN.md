# Desglose en tareas: [título del cambio]

> Lo escribe quien planifica, después de que la propuesta se aprueba ([`AGENT_WORKFLOW`](../AGENT_WORKFLOW.md), paso 5, "Desglose en tareas"). Cada tarea la puede implementar otra persona u otro modelo más pequeño **sin haber leído la conversación**: todo lo que necesita está en su ficha.

**Propuesta aprobada:** [enlace o resumen en una línea]
**Clasificación:** [CRUD simple · CRUD complejo · workflow · entre módulos · bug · refactor]

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | | — | BD |
| 2 | | 1 | Servidor |
| 3 | | 2 | Cliente |

Tareas sin dependencia entre sí se pueden hacer en paralelo.

---

## Tarea N — [verbo + qué, por ejemplo "Crear la migración de tbl_brands"]

| | |
| --- | --- |
| **Objetivo** | Una frase: qué existe o qué cambia cuando la tarea termina |
| **Archivos que crea o modifica** | Rutas exactas, verificadas (la carpeta padre existe) |
| **No tocar** | Archivos y comportamientos fuera del alcance |
| **Copiar la forma de** | Ruta del archivo de referencia (por ejemplo `server/src/modules/security/profiles/profiles.service.js`) |
| **Reglas que aplican** | Enlaces al estándar, DEC e invariantes concretos (no "seguir engineering/") |
| **Datos concretos** | Nombres de tabla, columnas, permisos (`per_id` y `per_key`), textos de mensajes, rutas de URL: todo lo que la tarea no debe inventar |

**Pasos**

1. …
2. …

**Criterios de aceptación**

- [ ] Comportamiento verificable 1 (caso válido)
- [ ] Comportamiento verificable 2 (caso inválido o sin permiso)
- [ ] Sin cambios fuera de "Archivos que crea o modifica"

**Verificación**

```bash
cd server && npm run lint && npm test
```

**Si la ficha no alcanza:** parar y reportar qué falta. No decidir arquitectura, nombres, permisos ni reglas de negocio que la ficha no da.
