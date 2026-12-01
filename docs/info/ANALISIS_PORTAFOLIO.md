# Análisis de los portafolios: datos para el modelo de productos e inventario

> Borrador (docs/ no es regla). Fuente: `LISTA DE PRECIOS PORTAFOLIO DE INSUMOS LINEA HOSPITALARIA. LISTA 4.docx` y `PORTAFOLIO DE MEDICAMENTO 2.docx`, revisados el 2026-12-01. Estos dos documentos son el inventario inicial del sistema. Sirve de insumo para la spec del catálogo de productos (`admin/`) y del inventario (`inventory/`), [DEC-039](../../engineering/decisiones/DEC-039-areas-dominio-insumos.md).

## 0. Decisiones del usuario (2026-12-01)

Estas decisiones mandan sobre las recomendaciones de las secciones 2 a 4 cuando chocan.

| Tema | Decisión |
| --- | --- |
| Clientes | **Todos los clientes son veterinarios** (clínicas y empresas veterinarias). Compran productos de uso humano y de uso veterinario |
| Registro sanitario | **Un campo de texto en el producto.** No hay tabla de registros ni relación entre registros y productos: no se hace nada más con ese dato |
| Precios | Las "listas" (lista 1, lista 4, lista final) son borradores manuales, no listas por cliente. **Cada producto tiene un precio de venta.** Los portafolios para enviar a los clientes se generan desde el sistema |
| Precios dudosos | Se cargan como están y se revisan a mano (por ejemplo, el tubo 5.0 a 45.900 puede ser una caja x 10 o un error) |
| Unidad de venta | **Cada producto tiene una unidad de venta**: la caja de agujas es 1 unidad (las agujas solo se venden por caja). El contenido (x 100) es informativo |
| Código | Lo escribe quien crea el producto. La carga inicial usa los códigos actuales; los repetidos se corrigen antes de cargar |
| Exportar | Los productos se exportan a Excel con los filtros del listado |
| IVA | Hoy no se cobra. Cada producto indica si lleva IVA; si lleva, la **tarifa es editable** (19 % por defecto). Los medicamentos veterinarios (ICA) van sin IVA |
| Cadena de frío | Indicador sí o no en el producto, que se marca al crearlo |
| Vencimiento | **No se bloquea la venta.** Se muestra un **aviso** para vender pronto los lotes que vencen dentro del umbral. El umbral es **único para todos los productos**, por defecto **6 meses**, y se puede cambiar |
| Proveedores | **Un producto puede tener varios proveedores**, cada uno con su propio precio de compra |
| Tipo de producto | Tabla de tipos que decide el formulario. **Equipo** habilita el número de serie, **opcional** (un atril no lo tiene) |
| Serial | Se registra por unidad física al recibir el equipo y se elige al despachar |
| Fechas | El sistema usa un solo formato. Las fechas del documento se convierten al cargarlas |
| Cantidades y costos | Vienen en otro documento que el usuario entregará después |

## 1. Qué contienen

Cada fila es **un producto con su lote actual y su precio**, todo en un solo texto libre. El sistema tiene que separar ese texto en datos del producto, del lote y del precio.

| Documento | Secciones (líneas de producto) | Filas aprox. |
| --- | --- | --- |
| Insumos (lista 4) | Insumos hospitalarios · Insumos para veterinaria · Suturas veterinarias · Equipos médicos · Instrumental quirúrgico · Insumos de laboratorio | ~160 |
| Medicamentos | Uso intrahospitalario · Administración de líquidos · Uso veterinario · Pruebas rápidas veterinarias | ~105 |

Un producto puede ser un **insumo (dispositivo médico)**, un **medicamento**, un **equipo médico**, **instrumental**, un **reactivo de diagnóstico** o un **químico** (formol, alcohol industrial). Además, cada producto es de **uso humano** o **uso veterinario**.

## 2. Qué dato va en qué tabla

### Producto (catálogo, `admin/`)

| Dato | Ejemplo en el documento | Observación |
| --- | --- | --- |
| Código interno | — | Hace falta uno propio y único. Los códigos del documento (`2-A`, `16-D-VET`) se repiten (cada sección vuelve a 1; `60-M` y `38-E` aparecen dos veces) |
| Código anterior | `2-A`, `PGA-0-VET` | Opcional, para buscar por el código que ya conocen los clientes |
| Nombre | AGUJA HIPODÉRMICA ESTÉRIL 18G X 1½" | Lo que se muestra en cotizaciones y pedidos |
| Descripción | Medidas, color, material, modo slip / luer lock | Texto libre. Tallas, calibres, colores y medidas varían demasiado para ser columnas |
| Tipo de producto | Insumo, medicamento, equipo, instrumental, reactivo, químico | Catálogo. Decide qué campos se piden |
| Línea o categoría | Hospitalario, laboratorio, suturas, administración de líquidos… | Catálogo. Corresponde a las secciones del documento |
| Uso | Humano / veterinario | Indicado por el sufijo `VET`, "uso exclusivo para veterinaria" o un registro ICA |
| Marca | DISPOCOL, ZIBOJECT, MEDICAL SUPPLIES | Catálogo. Hoy viene escrita de varias formas (MEDICAL SUPPLIES / MEDICAL SUPPLIES CORP; GENÉRICO / GENÉRICA) |
| Laboratorio o fabricante | DELTA, BIOSANO, FRESENIUS KABI | Catálogo. En medicamentos, la marca es el nombre comercial (DELTKACINA) y el laboratorio es otro dato |
| Referencia o modelo del fabricante | JEAH-004, GMD30-RP, 215-4000 | Opcional |
| Presentación (empaque) | CAJA X 100 UNIDADES, CAJA X 5 AMPOLLAS, FCO X 500 ML | Tipo de empaque (catálogo: caja, frasco, ampolla, vial, bolsa, pote…) + cantidad + unidad de contenido |
| Registro sanitario | INVIMA 2024DM-0028356 | Ver la sección siguiente |
| Estéril | Estéril / no estéril | Opcional. El método (óxido de etileno, rayos gamma) va en la descripción |
| ¿Maneja lote? | Riñonera, cuchillas, soporte: "no requiere lote" | Indicador del producto |
| ¿Maneja vencimiento? | Instrumental y espéculo: lote sí, vencimiento no | Indicador del producto, independiente del anterior |
| ¿Maneja serial? | Fonendoscopio, tensiómetro, sensor SpO2 | Equipos: el serial identifica cada unidad (ver la pregunta 4) |
| Lleva IVA | — | Sí o no (sección 0) |
| Cadena de frío | Insulina, eritropoyetina | Sí o no (sección 0) |
| Precio de venta | $14.500 | Uno por producto (sección 0) |

**Variantes:** el mismo artículo en varias tallas o calibres (guantes XS a L, tubo endotraqueal 2.0 a 9.0, sonda Nelaton FR4 a FR20) tiene precio y lotes distintos. Cada variante es **un producto propio**. Agruparlas no hace falta para empezar.

### Datos solo de medicamentos

| Dato | Ejemplo | Observación |
| --- | --- | --- |
| Principio activo + concentración | ÁCIDO TRANEXÁMICO 500 MG/5 ML | **Puede haber más de uno**: Berodual (fenoterol + ipratropio), hioscina + dipirona, Plasvit (6 vitaminas). Va en una tabla hija |
| Forma farmacéutica | Solución inyectable, polvo para reconstituir, cápsula, tableta, suspensión oral, jalea, aerosol, emulsión | Catálogo |
| Vía de administración | I.V, I.M, S.C, oral, tópica, inhalada, epidural, intraarticular | Catálogo. **Puede haber varias** (I.V / I.M / S.C) |

Los documentos no hablan de **cadena de frío**, pero la insulina y la eritropoyetina la necesitan. Hace falta un indicador de "requiere refrigeración" para avisar al recibir y al despachar (pregunta 5).

### Registro sanitario

Aparecen seis clases de autorización, no solo "INVIMA":

| Clase | Ejemplo |
| --- | --- |
| Registro INVIMA de dispositivo médico (`DM`) | 2024DM-0028356 |
| Registro INVIMA de medicamento (`M`, `MB`) | 2022M-0017961-R1, 2020MB-0009288-R1 |
| Registro INVIMA de reactivo de diagnóstico (`RD`) | 2021RD-0002052-R1 |
| Autorización de medicamento vital no disponible | INVIMA 2025001821 (norepinefrina, bicarbonato, cloruro de potasio, lidocaína) |
| Notificación sanitaria obligatoria (cosmético) | NSOC-67373-15CO (alcohol 70 %) |
| Registro ICA (veterinario) | ICA 3347-DB, 8537-MV |
| No requiere | Gorro, polainas, riñonera, cuchillas |

Un mismo registro puede repetirse en varios productos; por ejemplo, 2021DM-0023619 está en todos los tubos endotraqueales Janamed. Aun así, **se guarda como texto en el producto** (sección 0).

### Lote (inventario, `inventory/`)

| Dato | Ejemplo | Observación |
| --- | --- | --- |
| Producto | — | — |
| Número de lote | 250-406, SH-240-9101 | Texto. **Un producto tiene varios lotes a la vez**: las tijeras traen dos (PSI-848 y PSI-344) |
| Fecha de vencimiento | 09.05.2030 | Fecha. Vacía si el producto no maneja vencimiento |
| Lote de esterilización | Bata "lote esterilizado 975"; sonda "lote de esterilización (EO) 25-06-03" | Opcional, solo algunos insumos estériles |
| Cantidad disponible | — | **No aparece en los documentos.** Hay que hacer un conteo físico inicial |
| Costo de compra | — | No aparece (son listas de venta). Necesario para la utilidad |

### Venta y entrega (`sales/`)

- **Domicilio** en el área metropolitana. Los domingos y festivos tiene un recargo, pero el valor no coincide entre los documentos: $7.000 en insumos y $8.000 en medicamentos.
- Los **kits** se venden como un solo producto: el glucómetro trae tiras y lancetas, cada una con su propio lote, y el sistema de disección trae 9 piezas. Para empezar se tratan como un producto con un lote. Controlar el lote de cada componente es otra decisión.

## 3. Hallazgos que el sistema debe atender

**Productos vencidos o por vencer en el portafolio actual** (corte al 2026-12-01). Esto confirma que hace falta controlar el vencimiento y vender primero lo que vence antes (FEFO):

| Estado | Producto | Vencimiento |
| --- | --- | --- |
| Vencido | Placa electroquirúrgica Cardiomed | 2025-11-02 |
| Vencido | Lápiz electroquirúrgico Janamed (esterilización) | 2025-12-19 |
| Vencido | Tiras del kit glucómetro Glucoquick | 2025-07-07 |
| Vencido | Bupirop 0.5 % (lote 401-81) | 2026-04-30 |
| Vencido | Hematofos B12 | 2026-04-30 |
| Vencido | Amikacina Deltkacina | 2026-06-30 |
| Vencido | Tubos Minicolet azul | 2026-07-03 |
| Vencido | Tiras CareSens del kit | 2026-09 |
| Vencido | Sonda Levin FR12 | 2026-10 |
| Vencido | Aguja 24G Dispocol | 2026-11-29 |
| Vencido | Cloruro de potasio Pisa | 2026-11-30 |
| Vencido | Lidocaína + epinefrina veterinaria | 2026-11-30 |
| Vence este mes | Betazkov, tubo endotraqueal 8.0 | 2026-12 |

**Calidad de los datos**, a corregir antes de cargarlos (la carga inicial debe pasar por una revisión, no importarse a ciegas):

- **Códigos repetidos** entre secciones y dentro de una misma sección (`60-M`, `38-E`).
- **Filas sin código**, filas vacías y **productos sin precio**: fonendoscopio (ítem 28), triamcinolona veterinaria, Bupirop (lote 401-81) y Glomax.
- **Precios dudosos**: tubo endotraqueal 5.0 a 45.900 (los demás tamaños están a 5.900); levetiracetam escrito "$40.000-".
- **Fechas en más de diez formatos**: 30.09.2027, 2030.04.05, 13-ABRIL-2028, 12/26, 04.2028, 300427…
- **Registros mal escritos**: 202025DM-0031485, 2019DM-002020280, 2021006662. La pregabalina tiene un registro `DM`, que corresponde a dispositivo y no a medicamento.
- **Unidades dudosas**: alcohol industrial "contenedor x 1.9 ML" (probablemente litros); "gradilla x 100 ML" en los tubos de extracción.
- **Errores de escritura en marcas y nombres**: ZIBOJECTL, HOHA BISTURÍ, BRAUM / BRAUN.

## 4. Preguntas abiertas

Todas resueltas en la sección 0. El diseño sigue en [`SPEC_CATALOGO_PRODUCTOS.md`](../specs/SPEC_CATALOGO_PRODUCTOS.md).

Pregunta original sobre seriales, ya resuelta:

- **Equipos con serial.** Algunos equipos (tensiómetro, fonendoscopio, sensor SpO2) traen un **número de serie único por unidad**, distinto del lote. Si se registra qué serial se vendió a qué cliente, se puede atender la garantía o un reclamo de ese equipo exacto. Si no, el equipo se maneja como cualquier producto, por lote o sin lote.
