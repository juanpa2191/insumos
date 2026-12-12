# DEC-044 — Lector de facturas local, en un proceso aparte

**Fecha:** 2026-12-11 · **Tipo:** Obligatoria · **ADR:** —

## Contexto

La compra se puede llenar desde una foto de la factura del proveedor ([SPEC_LECTURA_FACTURAS](../../docs/specs/SPEC_LECTURA_FACTURAS.md), [desglose de la etapa 2](../../docs/specs/DESGLOSE_LECTURA_FOTO.md)). El usuario descartó los servicios externos que cobran por lectura: el lector debe correr dentro del servidor.

Leer una foto toma de 15 a 45 s de CPU y de 120 a 260 MB de memoria. Si corriera dentro del proceso de la API, bloquearía todas las demás peticiones mientras lee.

## Decisión

- **Motor:** `onnxruntime-node` y `sharp`, con versión exacta. Usa dos modelos PaddleOCR en ONNX, de licencia Apache 2.0: detección PP-OCRv4 y reconocimiento latino PP-OCRv5. Los modelos y el alfabeto están en `server/src/modules/purchasing/purchases/invoiceReader/models/` y van en el repositorio. No se descarga nada al instalar ni al arrancar.
- **Proceso aparte:** el lector corre en un proceso hijo (`child_process.fork`, archivo `ocrWorker.js`), nunca en el de la API. Hay uno solo:
  - se crea al primer uso;
  - lee una foto a la vez: si está ocupado, la API responde 503;
  - una lectura que pasa de 120 s termina el proceso y responde 503;
  - tras 10 minutos sin uso se cierra y devuelve su memoria;
  - si el servidor se cierra, el proceso también.
- **Lo leído es una propuesta.** La ruta de lectura no escribe en la BD. Al guardar, `save_purchase` vuelve a validar todo y recalcula los importes con `money.utils` (DEC-024). Los números leídos en la foto se usan solo para reconocer renglones y comprobar cuentas: por eso `invoiceParse.js` está en las excepciones del guardián de punto flotante.
- **La foto no se guarda.** Llega en binario (`express.raw`, solo en esa ruta), hasta 5 MB. El tipo se valida por la firma del archivo. Hay un límite de 30 lecturas cada 15 minutos por usuario.
- **El XML (etapa 3, DESGLOSE_LECTURA_XML) se lee sin dependencias:** lector XML propio que rechaza DTD y entidades declaradas (`xmlRead.js`), y el .zip abierto en memoria con `zlib` y tope de 5 MB por entrada (`zipRead.js`). Misma respuesta que la foto; la ruta `read_invoice_xml` comparte permiso y límite.
- **Imagen de producción:** `onnxruntime-node` trae binarios de todas las plataformas. El `Dockerfile` borra los de Windows y macOS. El script `postinstall` del paquete, que descarga los binarios de CUDA, no se necesita y no se aprueba en `allowScripts`.

## Descartado

- **Modelo de visión externo (pago por uso):** lo descartó el usuario.
- **Un hilo (`worker_threads`):** no se puede terminar con limpieza si se cuelga, y los módulos nativos se cargan en el mismo proceso que la API.
- **Leer en el teléfono:** exige una descarga pesada y es lento en equipos modestos.
- **Tesseract:** en la etapa 0 leyó peor las fotos torcidas y con sellos.

## Qué implica

- Cambiar de modelos o de motor exige repetir la medición con las fotos de referencia (`docs/info/lectura_facturas/`).
- Las reglas de armado de renglones (`invoiceParse.js`) se ajustan con fotos nuevas y se comparan contra `truth.cjs`. Ajustarlas con las mismas fotos con que se mide no es una medición independiente.
- **En Railway:** el servicio necesita memoria para el proceso del lector, unos 300 MB más.

## Dónde

`server/src/modules/purchasing/purchases/invoiceReader/` (`ocrEngine.js`, `ocrWorker.js`, `ocrRunner.js`, `invoiceParse.js`, `invoiceLines.js`, `invoiceHeader.js`, `productMatch.js`, `invoiceReading.service.js`, y para el XML `xmlRead.js`, `zipRead.js`, `invoiceXml.js`), `purchases.routes.js` (`read_invoice_photo`, `read_invoice_xml`, `convert_invoice_units`), `Dockerfile`.
