# Prototipo del lector de facturas (etapa 0)

Prueba técnica de [`SPEC_LECTURA_FACTURAS`](../../specs/SPEC_LECTURA_FACTURAS.md). No es código del sistema: sirve de base para la etapa 2, donde se reescribe con los estándares del servidor.

| Archivo | Qué hace |
| --- | --- |
| `engine.cjs` | Lee el texto de la foto (detección, giro automático, reconocimiento) |
| `lines.cjs` | Corrige la inclinación y arma las líneas |
| `parse.cjs` | Reconoce las columnas, arma los renglones y hace las cuentas de control. Ejecutado solo, compara contra `truth.cjs` |
| `truth.cjs` | Datos correctos de las facturas, pasados a mano: cantidad, valor, lote, vencimiento, % de descuento, % de IVA |
| `run.cjs` | Lee fotos y guarda el texto: `node run.cjs 1920 1,2,3` |
| `dict.txt` | Alfabeto del modelo latino |

Para correrlo hacen falta `onnxruntime-node` 1.31.1 y `sharp` 0.35.6, y dos modelos que no se copiaron: `ch_PP-OCRv4_det_infer.onnx` (paquete `rapidocr_onnxruntime`) y `latin_PP-OCRv5_mobile_rec` (Hugging Face, `monkt/paddleocr-onnx`). Las rutas de los modelos, de `dict.txt` (`latin/dict.txt`) y de las fotos (`../fac/01.jpeg`…) están escritas en el código para la carpeta de la prueba: hay que ajustarlas.
