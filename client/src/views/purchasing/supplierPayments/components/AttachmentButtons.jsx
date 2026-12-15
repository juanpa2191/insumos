// Elegir los soportes de un pago: "Tomar foto" abre la cámara del teléfono; "Elegir archivos", las fotos o
// los PDF guardados. Las fotos se reducen aquí; entrega [{ id, name, blob }] listos para subir.
import PropTypes from 'prop-types';
import { useRef, useState } from 'react';
import { Button, Stack } from '@mui/material';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import PhotoCameraIcon from '@mui/icons-material/PhotoCameraOutlined';
import { newIdempotencyKey } from 'utils/idempotency';
import { shrinkPhoto } from 'utils/photo';
import { showError } from 'services/ToastService';
import { MAX_ATTACHMENT_BYTES } from '../paymentOptions';

const MAX_SIDE = 2000;
const isPdf = (file) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

export default function AttachmentButtons({ room, disabled = false, onPick }) {
  const camera = useRef(null);
  const picker = useRef(null);
  const [busy, setBusy] = useState(false);

  const choose = async (event) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    if (!files.length) return;
    if (files.length > room) {
      showError(room > 0 ? `Solo puedes agregar ${room} más.` : 'El pago ya tiene todos los soportes que admite.');
      return;
    }
    setBusy(true);
    const ready = [];
    for (const file of files) {
      if (!isPdf(file) && !file.type.startsWith('image/')) {
        showError(`${file.name}: debe ser una foto o un PDF.`);
        continue;
      }
      const blob = isPdf(file) ? file : await shrinkPhoto(file, MAX_SIDE, 0.85);
      if (blob.size > MAX_ATTACHMENT_BYTES) {
        showError(`${file.name}: debe pesar máximo 5 MB.`);
        continue;
      }
      // La clave es del archivo: reintentar su subida no lo duplica.
      ready.push({ id: newIdempotencyKey(), name: file.name, blob });
    }
    setBusy(false);
    if (ready.length) onPick(ready);
  };

  const blocked = disabled || busy || room <= 0;
  return (
    <>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={choose} aria-label="Foto del soporte" />
      <input
        ref={picker}
        type="file"
        accept="image/*,application/pdf"
        multiple
        hidden
        onChange={choose}
        aria-label="Archivos del soporte"
      />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} useFlexGap>
        <Button
          variant="outlined"
          startIcon={<PhotoCameraIcon />}
          disabled={blocked}
          onClick={() => camera.current.click()}
          sx={{ minHeight: 44, flex: 1, display: { md: 'none' } }}
        >
          Tomar foto
        </Button>
        <Button
          variant="outlined"
          startIcon={<AttachFileIcon />}
          disabled={blocked}
          onClick={() => picker.current.click()}
          sx={{ minHeight: 44, flex: 1 }}
        >
          {busy ? 'Preparando…' : 'Elegir fotos o PDF'}
        </Button>
      </Stack>
    </>
  );
}

AttachmentButtons.propTypes = {
  /** Cuántos soportes más admite el pago. */
  room: PropTypes.number.isRequired,
  disabled: PropTypes.bool,
  onPick: PropTypes.func.isRequired
};
