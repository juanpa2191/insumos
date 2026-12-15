# Spec: cargar la factura del proveedor en la compra (foto o XML)

> **Aprobada** (2026-12-10). Amplía [`SPEC_COMPRAS`](SPEC_COMPRAS.md). Etapa 0 (prueba técnica) terminada el 2026-12-10; etapas 1 (descuentos y fecha de pago), 2 (foto) y 3 (XML) construidas el 2026-12-11. Falta: la prueba en el teléfono con facturas nuevas, la medición en Railway y probar el XML con archivos reales de proveedores.

## Problema

Cada factura de compra se digita renglón por renglón. La factura ya trae esos datos impresos, y casi siempre también existe en XML.

## Comportamiento deseado

1. En "Registrar compra", el botón **Cargar factura** recibe una o varias fotos, o el XML (o el .zip) de la factura electrónica.
2. La compra se llena con el proveedor, el número y **todos** los renglones leídos. No se guarda nada todavía.
3. El usuario revisa cada renglón, corrige lo que haga falta, llena la fecha de pago y, si aplica, el descuento.
4. Guarda el borrador o finaliza con "Guardar y confirmar", como hoy.

## Decisiones del usuario

| # | Decisión | Efecto |
| --- | --- | --- |
| 1 | Sin cobro por lectura ni servicios externos (2026-12-10) | El lector corre en el propio servidor |
| 2 | Antes de guardar se muestran todos los productos, para un doble chequeo | Nada se guarda ni se confirma solo |
| 3 | La compra lleva un **porcentaje de descuento manual** | Empieza en 0. El lector nunca lo llena |
| 4 | Cada producto muestra su **valor, su descuento y el total con ese descuento** | Campo nuevo de descuento por línea, aparte del porcentaje de la compra |
| 5 | **No se registra mercancía a crédito** antes de pagarla | La fecha de pago es obligatoria |
| 6 | La fecha que se registra es la **de pago**, no la de la factura, y la escribe el usuario | Campo vacío al abrir. No se toma del sello ni de la factura |

## Lo que se midió

29 fotos reales, revisadas el 2026-12-10: 26 documentos distintos, 18 proveedores y 81 renglones. El lector fue RapidOCR (Python), en el equipo de desarrollo.

| Dato | Leído bien |
| --- | --- |
| Costo unitario | 77 de 80 |
| Lote | 63 de 67 |
| Total del renglón | 59 de 66 |
| Renglones con los tres datos bien (los que la factura trae legibles) | 70 de 81 |

**Límites de la medición:** comprueba que el valor aparece en el texto leído, no que quede asignado a su renglón. No midió cantidades, vencimientos ni el reconocimiento de productos. Las fotos se giraron a mano antes de leerlas. La referencia fue una lectura visual de las mismas fotos. Tiempo: 9 a 50 segundos por foto.

El QR dio datos útiles en 5 de 27 fotos: es una ayuda para el encabezado, no la base.

## Revisión en pantalla

Es la misma ventana de la compra, no una pantalla aparte. Primero el teléfono.

| Marca | Significado | Qué hace el usuario |
| --- | --- | --- |
| Reconocido | El proveedor ya usó esa misma descripción para este producto, o el código de barras estándar del XML coincide | Revisa |
| Sugerido | El nombre se parece, sin certeza | Acepta o cambia |
| Sin producto | No hay coincidencia | Lo busca, lo crea (con `admin.products.create`) o lo descarta |

- Cada renglón muestra el **texto original de la factura** junto al producto elegido.
- La marca lleva texto e ícono, no solo color.
- Un dato ilegible queda **vacío y señalado**. No se inventa ni se reemplaza por el último lote recibido.
- Un renglón que no es mercancía ("Material de empaque") se descarta con un toque y queda visible como descartado, con opción de recuperarlo.
- Para guardar, cada renglón debe tener producto o estar descartado.
- Arriba se ve el resumen: "12 renglones leídos · 9 reconocidos · 2 sugeridos · 1 sin producto".
- Si se carga una factura cuando ya hay líneas, se pregunta si se agregan o se reemplazan.

### Controles

| Control | Aviso |
| --- | --- |
| Cantidad × costo, con el descuento impreso, contra el total del renglón | "El renglón no cuadra con la factura" |
| Suma de renglones contra el subtotal y el total impresos | Diferencia en pesos |
| Número de renglones contra "Total ítems", si la factura lo trae | "La factura dice 6 y se leyeron 5" |
| Lote existente con otro vencimiento | El aviso actual |
| Factura ya registrada para ese proveedor | El aviso actual (409) |

Los avisos no impiden guardar: el usuario decide. Las reglas actuales de la compra siguen bloqueando lo que hoy bloquean.

## Descuentos

Hay dos, y no se mezclan:

| Descuento | Ejemplo | Tratamiento |
| --- | --- | --- |
| **Del producto** (nuevo, por línea) | Alcost 45 % y 35 %; MCG y ADS 5 % | Porcentaje en la línea. Al cargar una factura se propone el impreso; siempre se puede corregir. A mano empieza en 0 |
| **De la compra** (nuevo, manual) | Medical Supplies 7 %, Gabrica 5 %, escritos a mano | Un porcentaje para toda la compra, que solo escribe el usuario |

Cada línea muestra: valor unitario, % de descuento, valor descontado y total con el descuento. Si hay descuentos por producto y además uno de compra, se avisa que se suman.

Si la factura no imprime el porcentaje pero el total del renglón es menor que cantidad × valor (El Rebaño: descuento de cliente del 10 % y "DESC % 0.00"), se propone el porcentaje que resulta y se señala.

**Cálculo** (lo hace el servidor, DEC-024; cada importe se redondea una vez):

| Paso | Regla |
| --- | --- |
| Bruto de la línea | cantidad × valor unitario |
| Descuento del producto | bruto × % de la línea |
| Subtotal de la línea | bruto − descuento del producto |
| IVA | subtotal de la línea × tarifa |
| Descuento de la compra | subtotal de la línea × % de la compra |
| Total | subtotal − descuento de la compra + IVA |

- El descuento del producto **baja la base del IVA** (así lo imprime ADS); el de la compra **no baja el IVA**: así se pagó la factura FRE 72397 (254.280 − 17.800 + 8.854 = 245.334). El descuento de la compra se aplica **a cada producto** (su subtotal × %) y se redondea a pesos enteros por producto; el de la compra es la suma (FRE 72397: 14.537,60 → 14.538 y 3.262 → 17.800).
- El **costo neto** (valor unitario con los dos descuentos) es el que va al kardex, al historial de precios y al cálculo de la ganancia.
- El último costo por proveedor guarda el valor **antes** de descuentos y el último % de descuento del producto, para proponer los dos en la próxima compra.

## Fecha de pago

- El campo "Fecha de factura" pasa a llamarse **"Fecha de pago"**, en la compra, el detalle, el listado, los filtros y la exportación. Empieza vacío; es obligatorio y no puede ser futuro.
- Se conserva la columna `pur_invoice_date`, con un comentario en la BD que aclara su significado. Renombrarla tocaría historial, tablero y costos sin ganar nada.
- Historial de precios, tablero de compras y último costo quedan ordenados por fecha de pago.
- La fecha impresa en la factura se muestra como referencia al revisar y **no se guarda**.

## Reconocer el producto

Orden de búsqueda: la misma descripción ya aprendida del proveedor → código de barras estándar del XML → una descripción aprendida casi igual (parecido ≥ 0,8 en los dos sentidos; solo sugerencia, con el producto aprendido) → el nombre del catálogo más parecido (solo sugerencia). **Por el nombre, no por el código** (decisión del usuario, 2026-12-11): el código que imprime cada proveedor es suyo, puede cambiar, y el lector puede tomar por código el número del renglón. Solo se usa el código de barras estándar (GTIN) que declara el XML. El buscador de productos encuentra el nombre por palabras en cualquier orden.

### Memoria (`tbl_supplier_product_aliases`, prefijo `spa`)

| Columna | Regla |
| --- | --- |
| `sup_id`, `prd_id` | FK |
| `spa_key` | `D:` + la descripción normalizada (mayúsculas, sin tildes, espacios simples, hasta 150). `UNIQUE` (`sup_id`, `spa_key`) |
| `spa_description` | Texto de la factura, para mostrarlo |
| `spa_invoice_units`, `spa_product_units` | Enteros ≥ 1, por defecto 1 y 1. "100 de la factura = 1 de mi producto" |
| autoría | Estándar |

Se aprende al **guardar** una compra revisada. La última corrección reemplaza la anterior.

### Unidades

Casos comprobados contra la carga de prueba:

| Factura | En el sistema | Equivalencia |
| --- | --- | --- |
| 300 agujas a $71,87 | 3 cajas a $7.187 | 100 = 1 |
| 500 catéteres a $1.200 | 10 cajas a $60.000 | 50 = 1 |
| 1 caja de solución salina a $227.900 | 100 bolsas a $2.279 | 1 = 100 |

Si la conversión no da una cantidad entera, el renglón se señala y no se convierte.

### Lotes y vencimientos

- Para buscar un lote existente se ignoran guiones, espacios, barras y puntos: `HD260625` encuentra `HD-260-625` y se propone **como ya está escrito**. La unicidad del lote en la BD no cambia.
- El mismo producto con dos lotes queda en dos líneas.
- Un vencimiento con solo mes y año toma el último día del mes, como en la lectura de códigos GS1.

## Base de datos

Una migración, con el número que siga:

| Tabla | Cambio |
| --- | --- |
| `tbl_purchases` | `pur_discount_percent` decimal(5,2), 0 por defecto, `CHECK` de 0 a menos de 100; `pur_discount` decimal(18,2), 0 por defecto; comentario en `pur_invoice_date` |
| `tbl_purchase_lines` | `pul_discount_percent` decimal(5,2) y `pul_discount` decimal(18,2), del producto; `pul_purchase_discount` decimal(18,2), su parte del descuento de la compra; los tres, 0 por defecto; `pul_net_unit_cost` decimal(18,2), que en las líneas existentes toma `pul_unit_cost` |
| `tbl_supplier_products` | `spr_last_discount_percent` decimal(5,2), 0 por defecto |
| `tbl_supplier_product_aliases` | Nueva |

## API

En `/api/purchasing/purchases`, con el permiso existente `purchasing.purchases.create` (301):

| Ruta | Qué hace |
| --- | --- |
| `POST /read_invoice_photo` | Una foto (JPG o PNG, validada por su firma, hasta 5 MB). Devuelve encabezado, renglones, totales y avisos. **No escribe** |
| `POST /read_invoice_xml` | XML o .zip, hasta 5 MB. La misma respuesta |
| `POST /save_purchase`, `/calculate_purchase` (existen) | Reciben además `discountPercent`, de la compra y de cada línea; guardar recibe por línea el origen (clave, descripción y equivalencia) para la memoria |

- La foto y el XML **no se conservan**.
- Lectura de fotos: una a la vez, en un proceso aparte, para no frenar el resto del sistema, con tiempo máximo y límite de peticiones por usuario. Si está ocupado, responde 503 y la pantalla ofrece reintentar.
- XML: sin entidades externas ni DTD. Del .zip se lee en memoria un solo XML, con tope de tamaño descomprimido.
- Lo leído es una propuesta: al guardar, el servidor vuelve a validar todo.

## Impacto

| Área | Impacto |
| --- | --- |
| Permisos | Ninguno nuevo |
| Transacciones y bloqueos | La memoria se escribe dentro de la transacción de `save_purchase`, con `PROVEEDOR` y `PRODUCTO` ya bloqueados. Sin orden nuevo |
| Idempotencia | Sin cambios. Leer no escribe |
| Auditoría | El descuento entra en los campos auditados de la compra |
| Invariantes | INV-I5 incluye el descuento: los totales siguen siendo la suma de las líneas redondeadas |
| Inventario, historial de precios y ganancia | Pasan a usar el costo neto |
| Tablero de compras | El valor neto resta el descuento |
| Infraestructura | Lector y modelos dentro de la imagen de Railway: más tamaño y memoria |

## Alternativas descartadas

| Alternativa | Por qué no |
| --- | --- |
| Modelo de visión externo (pago por uso) | Lo descartó el usuario |
| Solo XML | Las cuentas de cobro no lo tienen, y lo que se tiene a mano es el papel |
| Lector en el teléfono | Descarga pesada y lenta en equipos modestos |

## Etapas

| Etapa | Contenido | Se pasa a la siguiente si |
| --- | --- | --- |
| **0. Prueba técnica** | Lector dentro del servidor, giro automático y armado de renglones, medidos con las 26 facturas. Sin pantallas ni BD | Aparecen todos los renglones en al menos 23 de 26, y ningún error de cantidad, costo o total pasa sin aviso. Además, cabe en la memoria de Railway |
| **1. Descuento y fecha de pago** | Migración, cálculo, costo neto y pantalla. No depende del lector. **Construida el 2026-12-11** ([desglose](DESGLOSE_DESCUENTO_FECHA_PAGO.md)); probada en el navegador a 360/390 px el 2026-12-11 | Tests y prueba en vivo |
| **2. Foto** | Lectura, revisión, controles y memoria por proveedor. **Construida el 2026-12-11** ([desglose](DESGLOSE_LECTURA_FOTO.md), DEC-044) | Prueba en el teléfono con facturas nuevas |
| **3. XML** | El mismo flujo con el archivo. **Construida el 2026-12-11** ([desglose](DESGLOSE_LECTURA_XML.md)), probada con facturas armadas según el anexo DIAN: **faltan archivos reales** | Requiere archivos reales de varios proveedores |

### Resultado de la etapa 0 (2026-12-10)

Lector en Node, dentro del proceso, sin servicios externos: `onnxruntime-node` y `sharp`, con un modelo de detección de 4,7 MB y uno de reconocimiento latino de 7,8 MB. Medido con 27 fotos (26 facturas, una de dos páginas; 81 renglones). Prototipo en [`docs/info/lectura_facturas/`](../info/lectura_facturas/README.md).

| Medición | Fotos con todos los renglones | Renglones encontrados | Renglones con todos los datos bien | Errores de cantidad, valor, descuento o IVA sin aviso |
| --- | --- | --- | --- | --- |
| 12 fotos usadas para ajustar las reglas | 12 de 12 | 55 de 55 | 51 | 0 |
| **15 fotos que las reglas no habían visto** | **9 de 15** | **15 de 26** | **11** | **0** |
| Las 27, después de corregir con todas a la vista | 27 de 27 | 81 de 81 | 75 | 0 |

- **La segunda fila es lo que se puede esperar hoy de un proveedor con un formato nuevo.** La tercera muestra que las fallas se pueden corregir, pero no es una medición independiente: las reglas se ajustaron con esas mismas fotos.
- Casi todas las fallas de la segunda fila fueron por no reconocer el encabezado de la tabla, no por leer mal el texto.
- Quedan 6 renglones con algún dato mal: 2 lotes con un carácter cambiado, que **ninguna cuenta detecta**; 2 descuentos cortados en la foto; un IVA y una cantidad, los dos con aviso. El lote siempre se confirma a mano.
- Giro automático correcto en 27 de 27. Entre 15 y 45 s por foto y 120–260 MB de memoria en el computador de desarrollo (4 núcleos).
- El QR sirvió en 5 de 27 fotos: no se usa.
- **Sin comprobar:** la memoria y el tiempo en Railway, y cuántos productos del catálogo se reconocen a partir de la descripción.

**Frente al criterio:** lo cumple con las facturas conocidas (26 de 26), pero falta confirmarlo con fotos nuevas y en Railway. Mientras tanto se puede construir la etapa 1, que no depende del lector.

Si la etapa 0 no alcanza el criterio, se vuelve a hablar con el usuario antes de construir la 2.

### Resultado de la etapa 2 (2026-12-11)

- El lector del servidor da los mismos renglones que el prototipo en las 27 fotos (27 de 27 iguales; 81 renglones, 75 con todos los datos bien, ningún error sin aviso), entre 13 y 36 s por foto.
- Encabezado: el proveedor se reconoce por el NIT en 23 de 27 fotos; el número de factura se propone cuando aparece con su prefijo conocido o con "No./N°/Factura" (varias fotos quedan sin número o con uno equivocado: **siempre se revisa**).
- Probado en vivo el 2026-12-11: por API (200 con la foto, 400 con un archivo que no es imagen, 401 sin sesión, conversión de unidades entera y no entera) y en el navegador a 360, 390 y 1440 px: leer la foto, proveedor y número propuestos, guardar bloqueado con renglones por revisar, agregar un sugerido, descartar, descuentos, guardar el borrador. La compra guardada enseñó el renglón (`tbl_supplier_product_aliases`) y la siguiente lectura de la misma factura lo dio como **Reconocido**. Los datos de prueba se borraron.
- **Falta:** probar con fotos nuevas tomadas con el teléfono y medir memoria y tiempo en Railway.

### Resultado de la etapa 3 (2026-12-11)

- En el proyecto no hay XML de proveedores: se probó con facturas armadas según el anexo técnico DIAN (UBL 2.1), sueltas, dentro del `AttachedDocument` y en un .zip hecho con Windows.
- Tests: lector XML (CDATA, entidades, DTD y XXE rechazadas, anidamiento), .zip (guardado, comprimido, cifrado, cortado, zip bomb cortado por el tope), factura (encabezado, prefijo, descuento por % o por valor, base de cantidad, cantidad no entera, renglón que no cuadra, suma) y servicio (proveedor por NIT, proveedor sin registrar, código de barras estándar, 400).
- Probado en vivo el 2026-12-11: por API (XML y .zip 200 con proveedor, número, fecha y renglones; DTD con entidad externa, texto, vacío y más de 5 MB → 400 con su mensaje; sin sesión 401) y en el navegador a 360, 390, 768 y 1440 px (cargar el .zip, revisar, guardar el borrador; la siguiente lectura dio el renglón como Reconocido). Los datos de prueba se borraron.
- **Falta:** probar con XML reales de varios proveedores (pueden poner el lote y el vencimiento en otros campos).

## Riesgos

- **Armar los renglones** es lo más incierto: 18 proveedores, 18 formatos. Por eso va primero.
- Dependencias nuevas en el servidor (`onnxruntime-node`, `sharp`): se aprueban con el desglose de la etapa 2. La primera trae binarios de varias plataformas (294 MB); la imagen de Railway solo necesita los de Linux (46 MB).
- Sellos y firmas sobre los números, hojas cortadas o dobladas: la pantalla guía la toma de la foto, pero habrá que corregir a mano.
- Un error que cuadra (un lote mal leído) no lo detecta ningún total. La revisión del usuario es el control final.

## Tests necesarios

Descuento (redondeo, IVA sin descontar, FRE 72397), costo neto en el kardex, conversión de unidades, búsqueda de lotes sin separadores, vencimientos en los formatos vistos, armado de renglones con los textos leídos (datos anonimizados), memoria por proveedor, archivo inválido, XML con entidades y .zip malicioso.

## Fuera de alcance

Controlar saldos o cuentas por pagar al proveedor, guardar la imagen de la factura y leer letra a mano. Recibir las facturas por correo se construyó aparte: [`SPEC_FACTURAS_CORREO`](SPEC_FACTURAS_CORREO.md).

## Documentación a actualizar al construir

`SPEC_COMPRAS`, `SPEC_PRECIO_GANANCIA`, `SPEC_HISTORIAL_PRECIOS`, `SPEC_TABLERO`, `DOMAIN_INVARIANTS` (INV-I5), `STACK`, `PROJECT_STATE` y una ficha DEC para el lector local.
