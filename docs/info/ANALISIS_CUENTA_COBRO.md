# Análisis de la cuenta de cobro: cómo se debe exportar el documento de cobro

> Borrador (docs/ no es regla). Fuente: `CUENTA DE COBRO N.6324- xxxx.pdf` (2 páginas, 26/11/2024), revisada el 2026-12-01. Es la base del PDF que generará `billing/` ([DEC-039](../../engineering/decisiones/DEC-039-areas-dominio-insumos.md)).

## Estructura del documento

| # | Bloque | Contenido | De dónde sale en el sistema |
| --- | --- | --- | --- |
| — | **Encabezado** (todas las páginas) | Logo "INSUMO médico-hospitalario" y la descripción de la empresa | Parámetros de la empresa (logo y texto) |
| — | **Título** | "CUENTA DE COBRO N. 6324" | Tipo de documento y **consecutivo** |
| — | **Datos del emisor** | NIT, persona natural, régimen simplificado, "no declarante de IVA", "Formato N.04" | Parámetros de la empresa |
| — | **Fecha** | Día · mes · año en casillas separadas | Fecha de emisión |
| 1 | **Debe a** | Nombre del emisor, NIT y razón comercial | Parámetros de la empresa |
| 2 | **Empresa solicitante** | NIT/CC, empresa, dirección, teléfono, solicitante del servicio | **Cliente** (`partners/customers`): documento con DV, razón social, teléfono, la **dirección principal** (con municipio DANE) y el **solicitante**, que es un campo del cliente ([SPEC_CLIENTES](../specs/SPEC_CLIENTES.md)) |
| 3 | **Descripción** | Tabla: ítem · por concepto de compra · valor · unidad · subtotal | **Líneas** del documento |
| — | **Total** | Total en número grande | Suma de las líneas |
| — | **Letras** | "CUATROCIENTOS TREINTA Y CUATRO MIL CIEN PESOS M/CTE" | Total convertido a letras |
| — | **Forma de pago** | "PLAZO MÁXIMO DE PAGO 7 DÍAS" | Plazo del cliente o del documento |
| — | **Observación** | Texto legal fijo: garantía, devoluciones, reclamos en 24 horas, letra de cambio (art. 774 del Código de Comercio), intereses de mora | Parámetro de texto |
| — | **Firma** | "Emite y transcribe este documento", firma, nombre, celular, teléfono, correo, dirección | Parámetros de la empresa (imagen de la firma) |
| — | **Pago** | Cuenta de ahorros para transferencias | Parámetros de la empresa |
| — | **Pie** (todas las páginas) | Código QR "para mayor información" y "Página X \| Y" | QR (ver las preguntas) y paginación |

### Cada línea de la tabla

| Columna | Ejemplo | Observación |
| --- | --- | --- |
| Ítem | `35`, `41-A`, `42-B-1` | **El código del producto.** Confirma que el código lo escribe la persona y viaja hasta el documento |
| Por concepto de compra | **OMEPRAZOL SÓDICO PARA INYECCIÓN 40MG.** Polvo liofilizado… LABORATORIO SEVEN PHARMA. LOTE NP-4102-A. VENCIMIENTO 30.05.2026. REG INVIMA 2023M-0021105 | **Nombre en negrilla** + descripción + laboratorio o marca + **lote y vencimiento del lote despachado** + registro sanitario |
| Valor | $5.000 | Precio unitario |
| Unidad | 10 | En realidad es la **cantidad** |
| Sub-total | $50.000 | Valor × cantidad |

El tramadol aparece como "unidad de empaque x 10 ampollas" a $15.000 con cantidad 1: confirma que **la caja es la unidad de venta**.

## Qué le exige esto al sistema

1. **Las líneas guardan una copia** del nombre, la descripción, el lote, el vencimiento, el registro y el precio en el momento de la venta. Si después cambia el catálogo, el documento emitido no cambia.
2. **El lote se elige al despachar** (FEFO) y se imprime en la línea. Una línea con dos lotes del mismo producto se parte en dos líneas.
3. **Consecutivo propio** por tipo de documento, que siga la numeración actual (la última conocida es la 6324). El número inicial se fija al arrancar.
4. **El sistema calcula los subtotales y el total.** La muestra tiene un error a mano: la última línea dice $25.600 × 1 = **$26.500**, y el total ($434.100) arrastra $900 de más. Calculado por el sistema, ese error no ocurre.
5. **Total en letras**, en español y en pesos ("… PESOS M/CTE").
6. **Datos de la empresa emisora configurables:** nombre, NIT, régimen, condición frente al IVA, descripción, dirección, teléfonos, correo, cuenta bancaria, texto legal, logo y firma. Se guardan en la tabla de parámetros generales (`tbl_settings`), cada uno con su clave.
7. **Datos del cliente:** NIT/CC, razón social, dirección, teléfono y el **solicitante**. Decidido el 2026-12-01 ([SPEC_CLIENTES](../specs/SPEC_CLIENTES.md)): el solicitante es siempre la misma persona, así que es un campo del cliente y no una tabla de contactos; el cliente tiene varias direcciones de entrega y la cuenta de cobro imprime la principal. El plazo de pago es fijo (7 días), no va por cliente.
8. **Con facturación electrónica**, el mismo documento suma IVA por línea, el CUFE y el QR de la DIAN. El diseño debe dejarle espacio a eso: tipo de documento y columnas de impuesto, vacías en la cuenta de cobro.
9. **Generación en el servidor** con `pdfkit`, como un "reporte de un registro" ([DEC-027](../../engineering/decisiones/DEC-027-reportes-listados.md)), con encabezado y pie repetidos en cada página.

## Decisiones del usuario (2026-12-01)

| Tema | Decisión | Efecto |
| --- | --- | --- |
| Código QR | Lleva a la **cuenta bancaria** para pagar | El QR se carga como **imagen** en los parámetros de la empresa (cada banco genera el suyo); no lo genera el sistema |
| "Formato N.04" | Solo un campo **Formato**: el usuario lo cambia cuando hay algo nuevo | Parámetro de texto editable, que se imprime tal cual |
| Plazo de pago | **Siempre 7 días** | Parámetro general (7), que se imprime en "Forma de pago". No va por cliente |
| Domicilio | Se cobra a algunos clientes y a otros no, **agregándolo como un producto** | Producto de tipo **Servicio** (sin inventario ni lote), que se agrega como línea cuando corresponde. El precio de la línea es editable (domingos y festivos) |

### Parámetros de la empresa (claves de `tbl_settings` que crea `billing/`)

Nombre del emisor, NIT, tipo de persona, régimen, condición frente al IVA, descripción de la empresa, dirección, celular, teléfono, correo, cuenta bancaria, **formato**, **plazo de pago en días** (7), texto legal, logo, firma, imagen del QR, y el **último consecutivo** de la cuenta de cobro (6324).
