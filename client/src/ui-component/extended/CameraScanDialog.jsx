// Lectura con la cámara del celular (SPEC_COMPRAS, "Componentes nuevos del cliente"). Abre la cámara
// trasera a pantalla completa y entrega el primer código leído: EAN, UPC, Code 128, DataMatrix o QR.
// La librería (@zxing/browser) se carga solo al abrir, para no pesar en el resto de la aplicación.
// La cámara exige HTTPS (o localhost) y el permiso del navegador; si falta, se dice por qué.
import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Dialog, IconButton, Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';

const cameraError = (err) => {
  if (!window.isSecureContext) return 'La cámara solo funciona con HTTPS. Usa la pistola o escribe el código.';
  if (err?.name === 'NotAllowedError') return 'El navegador no dio permiso para usar la cámara. Actívalo en la configuración del sitio.';
  if (err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError') return 'No se encontró una cámara en este equipo.';
  return 'No se pudo abrir la cámara.';
};

export default function CameraScanDialog({ open, onClose, onDetected, title = 'Leer con la cámara' }) {
  const video = useRef(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    let controls = null;
    let stopped = false;
    setError(null);

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(cameraError());
        return;
      }
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
        const hints = new Map([
          [
            DecodeHintType.POSSIBLE_FORMATS,
            [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128, BarcodeFormat.DATA_MATRIX, BarcodeFormat.QR_CODE]
          ],
          [DecodeHintType.ASSUME_GS1, false]
        ]);
        const reader = new BrowserMultiFormatReader(hints);
        if (stopped || !video.current) return;
        controls = await reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } } }, video.current, (result, _err, current) => {
          if (!result || stopped) return;
          stopped = true;
          current.stop();
          onDetected(result.getText());
        });
        if (stopped) controls.stop();
      } catch (err) {
        if (!stopped) setError(cameraError(err));
      }
    };
    start();

    return () => {
      stopped = true;
      controls?.stop();
    };
  }, [open, onDetected]);

  return (
    <Dialog open={open} onClose={onClose} fullScreen aria-label={title}>
      <Box sx={{ position: 'relative', flex: 1, bgcolor: 'common.black', display: 'flex', flexDirection: 'column' }}>
        <Stack direction="row" sx={{ alignItems: 'center', p: 1, color: 'common.white', zIndex: 1 }}>
          <Typography variant="subtitle1" sx={{ flex: 1, pl: 1, color: 'inherit' }}>
            {title}
          </Typography>
          <IconButton aria-label="Cerrar la cámara" onClick={onClose} sx={{ color: 'common.white' }}>
            <CloseIcon />
          </IconButton>
        </Stack>
        {error ? (
          <Stack spacing={2} sx={{ p: 3 }}>
            <Alert severity="warning">{error}</Alert>
            <Button variant="contained" onClick={onClose}>
              Volver
            </Button>
          </Stack>
        ) : (
          <Box sx={{ position: 'relative', flex: 1 }}>
            <Box component="video" ref={video} muted playsInline sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
            {/* Marco de referencia: el código va dentro del recuadro. */}
            <Box
              sx={{
                position: 'absolute',
                left: '10%',
                right: '10%',
                top: '30%',
                height: '40%',
                border: 3,
                borderColor: 'primary.light',
                borderRadius: 2,
                boxShadow: '0 0 0 100vmax rgba(0,0,0,0.35)'
              }}
            />
            <Typography variant="body2" sx={{ position: 'absolute', bottom: 24, left: 0, right: 0, textAlign: 'center', color: 'common.white' }}>
              Apunta al código de barras o al DataMatrix
            </Typography>
          </Box>
        )}
      </Box>
    </Dialog>
  );
}

CameraScanDialog.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onDetected: PropTypes.func.isRequired,
  title: PropTypes.string
};
