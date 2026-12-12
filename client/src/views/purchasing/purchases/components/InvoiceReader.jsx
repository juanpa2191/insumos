// Botón "Cargar factura (foto)" de la compra (DESGLOSE_LECTURA_FOTO, tarea 6). Recibe una o varias fotos
// (en el teléfono ofrece la cámara), las reduce a 2400 px por el lado mayor en JPEG y las manda una por
// una al lector del servidor, que tarda hasta un minuto por foto. Si la compra ya tiene productos,
// pregunta si lo leído se agrega o los reemplaza. No guarda nada: entrega lo leído para revisarlo.
// "Cargar factura (XML)" manda el XML o el .zip de la factura electrónica, que se lee al instante y
// llega con la misma forma (DESGLOSE_LECTURA_XML).
import PropTypes from 'prop-types';
import { useRef, useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Stack, Typography } from '@mui/material';
import PhotoCameraIcon from '@mui/icons-material/PhotoCameraOutlined';
import CodeIcon from '@mui/icons-material/CodeOutlined';
import { readInvoicePhotoAPI, readInvoiceXmlAPI } from 'api/requests/purchasesApi';
import { apiErrorMessage, showError } from 'services/ToastService';

const MAX_SIDE = 2400;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png'];
// El tipo de un XML o un .zip varía según el teléfono: se reconoce por la extensión (el servidor, por el contenido).
const IS_INVOICE_FILE = /\.(xml|zip)$/i;

/** La foto reducida a 2400 px por el lado mayor, en JPEG, ya derecha según su orientación. */
const shrink = async (file) => {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (blob) return blob;
  } catch {
    // Sin soporte para reducirla: se manda como está, si cabe.
  }
  return file;
};

/** Junta lo leído de varias fotos: el encabezado de la primera que lo trae y todos los renglones. */
const merge = (results) => {
  const several = results.length > 1;
  const first = (key) => results.find((r) => r[key])?.[key] ?? null;
  return {
    supId: first('supId'),
    supplierName: first('supplierName'),
    invoiceNumber: first('invoiceNumber'),
    printedDate: first('printedDate'),
    rows: results.flatMap((r) => r.rows),
    warnings: results.flatMap((r, i) => r.warnings.map((w) => (several ? `Foto ${i + 1}: ${w}` : w)))
  };
};

export default function InvoiceReader({ supId, hasLines, disabled = false, onRead }) {
  const input = useRef(null);
  const xmlInput = useRef(null);
  const [pending, setPending] = useState(null);
  const [progress, setProgress] = useState(null);

  const readFile = async (file, kind) => {
    if (kind === 'xml') return (await readInvoiceXmlAPI(file, supId)).data;
    const photo = await shrink(file);
    if (photo.size > MAX_BYTES) {
      showError('La foto debe pesar máximo 5 MB.');
      return null;
    }
    return (await readInvoicePhotoAPI(photo, supId)).data;
  };

  const read = async ({ files, kind }, mode) => {
    setPending(null);
    const results = [];
    try {
      for (let i = 0; i < files.length; i += 1) {
        setProgress({ current: i + 1, total: files.length, kind });
        const data = await readFile(files[i], kind);
        if (!data) return;
        results.push(data);
      }
      onRead(merge(results), mode);
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo leer la factura.'));
      if (results.length) onRead(merge(results), mode);
    } finally {
      setProgress(null);
    }
  };

  const choose = (fileList, kind) => {
    const files = [...(fileList ?? [])];
    if (!files.length) return;
    if (kind === 'photo' && files.some((f) => !TYPES.includes(f.type))) {
      showError('La foto debe ser JPG o PNG.');
      return;
    }
    if (kind === 'xml' && (files.length > 1 || !IS_INVOICE_FILE.test(files[0].name))) {
      showError('Elige un solo archivo: el XML o el .zip de la factura electrónica.');
      return;
    }
    // La foto se reduce antes de mandarla; el XML va como está.
    if (kind === 'xml' && files[0].size > MAX_BYTES) {
      showError('El archivo debe pesar máximo 5 MB.');
      return;
    }
    if (hasLines) setPending({ files, kind });
    else read({ files, kind }, 'replace');
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png"
        multiple
        hidden
        onChange={(e) => {
          choose(e.target.files, 'photo');
          e.target.value = '';
        }}
      />
      <input
        ref={xmlInput}
        type="file"
        accept=".xml,.zip,text/xml,application/xml,application/zip"
        hidden
        onChange={(e) => {
          choose(e.target.files, 'xml');
          e.target.value = '';
        }}
      />
      <Stack spacing={1}>
        <Button
          fullWidth
          variant="outlined"
          startIcon={<PhotoCameraIcon />}
          onClick={() => input.current.click()}
          disabled={disabled || Boolean(progress)}
          sx={{ minHeight: 44 }}
        >
          Cargar factura (foto)
        </Button>
        <Button
          fullWidth
          variant="outlined"
          startIcon={<CodeIcon />}
          onClick={() => xmlInput.current.click()}
          disabled={disabled || Boolean(progress)}
          sx={{ minHeight: 44 }}
        >
          Cargar factura (XML)
        </Button>
      </Stack>
      <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
        Foto derecha, completa y con buena luz; puedes elegir varias (una por hoja). O el XML o el .zip de la factura electrónica.
      </Typography>

      <Dialog open={Boolean(pending)} onClose={() => setPending(null)} maxWidth="xs" fullWidth>
        <DialogTitle>La compra ya tiene productos</DialogTitle>
        <DialogContent>
          <Typography>¿Agregas lo que se lea de la factura o reemplazas los productos que ya están?</Typography>
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
          <Button color="inherit" onClick={() => setPending(null)}>
            Cancelar
          </Button>
          <Button variant="outlined" onClick={() => read(pending, 'replace')}>
            Reemplazar
          </Button>
          <Button variant="contained" onClick={() => read(pending, 'append')}>
            Agregar
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(progress)} maxWidth="xs" fullWidth aria-labelledby="invoice-reading-title">
        <DialogTitle id="invoice-reading-title">Leyendo la factura</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Typography>
              {progress && progress.total > 1 ? `Foto ${progress.current} de ${progress.total}. ` : ''}
              {progress?.kind === 'xml' ? 'Leyendo el archivo de la factura electrónica.' : 'Puede tardar hasta un minuto por foto.'}
            </Typography>
            <Box>
              <LinearProgress aria-label="Leyendo la factura" />
            </Box>
          </Stack>
        </DialogContent>
      </Dialog>
    </>
  );
}

InvoiceReader.propTypes = {
  supId: PropTypes.number,
  hasLines: PropTypes.bool.isRequired,
  disabled: PropTypes.bool,
  onRead: PropTypes.func.isRequired
};
