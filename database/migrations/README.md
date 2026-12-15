# Migraciones

Estándar completo: [`engineering/standards/DATABASE_STANDARD.md`](../../engineering/standards/DATABASE_STANDARD.md).

- Provisionar desde cero: `../bdtemplate.sql` y después todas las migraciones en orden numérico.
- En desarrollo lo hace solo el servidor al arrancar (`DB_AUTO_SETUP=true`, [DEC-037](../../engineering/decisiones/DEC-037-aprovisionamiento-automatico-desarrollo.md)), o a mano con `npm run db:setup` en `server/`. Lo aplicado queda en `tbl_schema_migrations` con su huella SHA-256: una migración aplicada que cambia de contenido detiene el arranque.
- Nombre: `NNNN_descripcion_corta.sql`, número siguiente al más alto. Un archivo = un cambio lógico. Encabezado obligatorio (qué hace, de qué depende, qué asume).
- Una migración aplicada no se edita: se corrige con otra.
- Después de aplicar una migración que cambia estructura: `npx prisma db pull` y `npx prisma generate` en `server/`, y renombrar las relaciones de autoría.

## Invariantes declaradas en el esquema

| ID | Restricción | Migración |
| --- | --- | --- |
| INV-D01 | `uq_profiles_name_active`: nombre de perfil único entre no eliminados | `bdtemplate.sql` |
| INV-D02 | `uq_users_email_active`: correo de usuario único entre no eliminados | `bdtemplate.sql` |
| INV-D03 | `ck_user_permissions_granted`: una excepción concede (1) o niega (0) | `bdtemplate.sql` |
| INV-D04 | `ck_users_theme_mode`: tema `light` o `dark` | `bdtemplate.sql` |
| INV-D05 | `ck_pages_item_url`: una página de tipo `item` tiene URL | `bdtemplate.sql` |
| INV-D06 | `uq_<catálogo>_name_active`: nombre único entre no eliminados en categorías, marcas, laboratorios, presentaciones, formas farmacéuticas y vías de administración | `0005`–`0010` |
| INV-D07 | `uq_products_code_active`: código de producto único entre no eliminados | `0011` |
| INV-D08 | `ck_products_vat`: con IVA, tarifa en (0, 100]; sin IVA, tarifa nula | `0011` |
| INV-D09 | `ck_products_expiry_needs_lot`: un producto que maneja vencimiento maneja lote | `0011` |
| INV-D10 | `ck_products_content`: cantidad y presentación del contenido van juntas, cantidad ≥ 1 | `0011` |
| INV-D11 | `ck_products_price`: precio de venta ≥ 0 | `0011` |
| INV-D12 | `ck_product_types_service`: un tipo sin inventario no maneja serial, lote ni vencimiento | `0004` |
| INV-D13 | `uq_customers_document_active`: tipo + número de documento de cliente único entre no eliminados | `0018` |
| INV-D14 | `ck_customers_person_type`: persona `NATURAL` o `LEGAL` | `0018` |
| INV-D15 | `ck_departments_code` / `ck_municipalities_code`: el id es el código DANE y el municipio pertenece al departamento de su código | `0017` |
| INV-D16 | `ck_customer_addresses_flags`: principal 0/1 y orden ≥ 1 (al menos una y una sola principal: service) | `0019` |
| INV-D17 | `uq_suppliers_document_active`: tipo + número de documento de proveedor único entre no eliminados | `0021` |
| INV-D18 | `uq_product_barcodes_code`: un código de barras es de un solo producto (INV-I7) | `0023` |
| INV-D19 | `uq_purchases_invoice_active`: una factura de un proveedor una vez entre compras no eliminadas ni anuladas (INV-I4) | `0024` |
| INV-D20 | `ck_purchases_state`, `ck_purchases_confirmed_at`, `ck_purchases_delete_draft`: estado del workflow, fecha de confirmación ⇔ no borrador (INV-I3), solo un borrador se elimina | `0024` |
| INV-D21 | `ck_purchase_lines_values`: cantidad ≥ 1, costo ≥ 0, IVA entre 0 y 100, descuento del producto de 0 a menos de 100, subtotal = cantidad × costo − descuento, descuento de la compra entre 0 y el subtotal, total = subtotal − descuento de la compra + IVA | `0024`, `0043` |
| INV-D22 | `uq_inventory_lots_product_number`: un lote por producto y número (INV-I2) | `0024` |
| INV-D23 | `ck_inventory_movements_quantity`: una entrada suma y una anulación resta (nunca 0) | `0024` |
| INV-D24 | `uq_inventory_serials_active`: serial único por producto entre no anulados (INV-I6) | `0024` |
| INV-D25 | `ck_sales_state`, `ck_sales_dispatched_at`, `ck_sales_delete_draft`, `ck_sales_amounts`: estado del workflow, fecha de despacho ⇔ no borrador (INV-V1), solo un borrador se elimina, importes ≥ 0 | `0026` |
| INV-D26 | `ck_sale_lines_values`: cantidad ≥ 1, precio ≥ 0, IVA entre 0 y 100, total = subtotal + IVA; `ck_sale_status_history_states` | `0026` |
| INV-D27 | `ck_inventory_movements_type` y `ck_inventory_movements_quantity` ampliados: `PURCHASE` y `SALE_CANCEL` suman, `PURCHASE_CANCEL` y `SALE` restan (nunca 0) | `0026` |
| INV-D28 | `ck_customer_addresses_active`: una dirección inactiva no puede ser la principal | `0026` |
| INV-D29 | `ck_products_profit_percent`: el porcentaje de ganancia de referencia está entre −99,99 y 999,99 | `0028` |
| INV-D30 | `ck_purchase_lines_new_price`: el precio nuevo de una línea de compra es ≥ 0, y su porcentaje solo existe con precio y en rango | `0028` |
| INV-D31 | `ck_sale_lines_profit_percent`: la casilla es 0 o 1 y el porcentaje de la línea está en rango | `0028` |
| INV-D32 | `uq_billing_documents_active_sale` sobre `bdo_active_sal_id` (columna generada: la venta si es cuenta de cobro no anulada): una venta, a lo sumo una cuenta vigente (INV-B1) | `0031` |
| INV-D33 | `uq_billing_documents_number` (`bdo_type`, `bdo_number`): número único por tipo (INV-B2) | `0031` |
| INV-D34 | `ck_billing_documents_type`, `_state`, `_issued` (número y fecha de emisión ⇔ no borrador), `_number`, `_origin`, `_delete_draft`, `_amounts` (total = subtotal + IVA); `ck_billing_document_lines_values`; `ck_billing_document_history_states` | `0031` |
| INV-D35 | `tbl_company_images`: clave `LOGO`, `SIGNATURE` o `PAYMENT_QR`, tipo PNG o JPG, máximo 512.000 bytes | `0031` |
| INV-D36 | `ck_notifications_type` (tipo del catálogo) y `ck_notifications_link`: el enlace de una notificación es una ruta interna (empieza por `/`, no por `//`) | `0036` |
| INV-D37 | `ck_products_min_stock`: la existencia mínima de un producto es nula (sin aviso) o un entero mayor o igual a 0 | `0037` |
| INV-D38 | `ck_billing_document_lines_restock`: solo una línea de devolución (con `sll_id`) dice si vuelve a existencias; `uq_billing_line_serials_serial`: un serial se devuelve una vez por línea; los movimientos `RETURN` suman y `RETURN_CANCEL` restan (CHECK de tipo y signo) | `0038` |
| INV-D39 | `uq_push_subscriptions_endpoint`: un navegador suscrito (endpoint) pertenece a una sola sesión; `ck_push_subscriptions_endpoint`: el endpoint es `https://`; la FK a `tbl_sessions` con `ON DELETE CASCADE` borra la suscripción con su sesión | `0039` |
| INV-D40 | `ck_purchases_discount`: el descuento de la compra va de 0 a menos de 100 % y su valor es ≥ 0 | `0043` |
| INV-D41 | `uq_supplier_product_aliases_key`: una sola equivalencia por proveedor y clave de la factura; `ck_supplier_product_aliases_units`: unidades entre 1 y 100000 | `0044` |
| INV-D42 | `tbl_invoice_mails`: `UNIQUE` (`ima_uid_validity`, `ima_uid`): un correo del buzón se anota una vez; su resultado es uno del catálogo (CHECK) | `0045` |
| INV-D43 | `tbl_received_invoices`: `UNIQUE` sobre `rin_cufe` (una factura electrónica se recibe una vez) y CHECK estado ⇔ compra: tiene `pur_id` si y solo si está `REGISTERED` | `0045` |
| INV-D44 | `tbl_supplier_payments`: importe > 0, medio y estado del catálogo (CHECK), una clave de idempotencia por pago; `tbl_supplier_payment_invoices`: una factura aparece una sola vez por pago, con importe > 0 | `0046` |
| INV-D45 | `tbl_supplier_payment_attachments`: solo JPEG o PDF de 1 byte a 5 MB (CHECK); una clave de idempotencia por soporte | `0046` |
| INV-D46 | `tbl_supplier_payment_status_history`: la única transición es `REGISTERED` → `CANCELLED` (CHECK) | `0046` |
