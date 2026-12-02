# Desglose en tareas: precio de venta y porcentaje de ganancia

**Propuesta aprobada:** [`SPEC_PRECIO_GANANCIA.md`](SPEC_PRECIO_GANANCIA.md), aprobada por el usuario el 2026-12-02 con las decisiones 1-13 (el costo, sin IVA).
**Clasificación:** operación entre módulos (nivel 4): compras y ventas escriben en `admin/products` al confirmar y al despachar, con un permiso nuevo.

Los datos fijados (columnas, `CHECK`, `per_id` 106, endpoint, decisiones) están en la spec. Ninguna tarea los cambia. Esta ficha fija además lo que la spec deja al diseño:

| Tema | Decisión |
| --- | --- |
| Migraciones | `0028_create_sale_price_margin.sql` (columnas y `CHECK` de la spec), `0029_seed_price_permission.sql` (per_id 106, página 101, al Administrador) |
| `money.utils` | `PROFIT_PERCENT_PATTERN = /^-?\d{1,3}(\.\d{1,2})?$/`; `isProfitPercentInRange(v)`: [−99,99, 999,99]; `priceFromMarkup(cost, percent)`: `cost × (1 + percent / 100)` a 0 decimales, medio hacia arriba (el resultado se guarda con 2: `60000.00`); `markupFromPrice(cost, price)`: `(price / cost − 1) × 100` a 2 decimales; **null** si el costo es 0, falta o el resultado sale del rango |
| Permiso en el service | El controller calcula `canEditPrice = await hasEffectivePermission(req.user, PERMISSIONS.admin.products.editPrice)` y lo pasa al service. El service decide el 403 (testeable sin HTTP) |
| Mensajes | 403 `"No tienes permiso para cambiar el precio de venta."` · 400 `"{código} tiene dos precios de venta distintos."` · 400 `"El porcentaje de ganancia de {código} debe estar entre −99,99 y 999,99."` · 400 `"El porcentaje de ganancia de {código} necesita el precio de venta."` |
| Compra editada sin el permiso | No puede enviar precios nuevos (403). Las líneas conservan el precio y el porcentaje nuevos que el borrador ya tenía para ese producto (por `prd_id`), para no perder lo que fijó otro usuario |
| Venta editada sin el permiso | Marcar la casilla da 403. La casilla nunca se arrastra: sin el permiso queda desmarcada (el precio de la línea sí lo puede cambiar quien registra ventas) |
| Porcentaje al confirmar o despachar | El producto recibe el porcentaje guardado en la línea. En la venta, si la línea no trae porcentaje, se deriva del costo real del lote al despachar (`markupFromPrice`); sin costo, queda nulo |
| Bitácora del producto | `AUDIT_OPERATIONS.UPDATE` sobre `AUDIT_ENTITIES.PRODUCT` con `prd_sale_price` y `prd_profit_percent` (antes y después), solo si cambió algo |
| Formulario del producto | `profitPercent` opcional, con el permiso de editar productos (como el precio). No se calcula |
| Endpoint de cálculo | `POST /api/admin/products/calculate_sale_price`, cuerpo `{ cost, percent }` o `{ cost, price }` (uno de los dos). Respuesta `{ price, percent }` en texto. Con `percent` y sin costo: 400 `"Sin costo no se puede calcular el precio desde el porcentaje."` |

## Orden y dependencias

| # | Tarea | Depende de | Capa |
| --- | --- | --- | --- |
| 1 | Migraciones 0028 y 0029; arrancar o `db:setup`; `npx prisma db pull` | — | BD |
| 2 | `PERMISSIONS.admin.products.editPrice = 106`; `seed.js` (permiso 106); `money.utils` (patrón, rango, `priceFromMarkup`, `markupFromPrice`) con tests | 1 | Servidor |
| 3 | Productos: `profitPercent` en validación, `resolveProduct`, DTO, bitácora; `calculate_sale_price` (validación, service, controller, ruta) con tests | 2 | Servidor |
| 4 | Compras: validación de `newSalePrice` y `newProfitPercent`; `resolveLines` (rango, porcentaje sin precio, dos precios); `savePurchase` con `canEditPrice` y el arrastre; DTO de la línea con `currentSalePrice`, `currentProfitPercent`, `newSalePrice`, `newProfitPercent`; `confirmPurchase` actualiza el producto con bitácora; tests | 2 | Servidor |
| 5 | Ventas: validación de `updateProductPrice` y `profitPercent`; `resolveLines`; `saveSale` con `canEditPrice`; `getAvailableLots` con `unitCost` solo con el permiso; DTO de la línea; `dispatchSale` actualiza el producto con bitácora; tests | 2 | Servidor |
| 6 | Cliente: `calculateSalePriceAPI`; componente `SalePriceFields` (dos cajas bidireccionales con vista previa del servidor a 300 ms); línea de la compra (precio actual y cajas); línea de la venta (% y casilla); formulario del producto (% de referencia) | 3, 4, 5 | Cliente |
| 7 | Documentación de la spec, sección "Documentación a actualizar" | 6 | Docs |

**Verificación de cada tarea:** `cd server && npm run lint && npm test`; en la 6 además `cd client && npm run lint && npm run build`. Al final, prueba en vivo de la API con el producto 35: guardar sin permiso (403), confirmar y ver el precio nuevo, despachar con la casilla.

**Si una ficha no alcanza:** parar y reportar qué falta.
