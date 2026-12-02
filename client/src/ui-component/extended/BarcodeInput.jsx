// Campo para leer códigos de barras (SPEC_COMPRAS, "Lector"), reutilizable en compras y ventas.
// - Pistola USB o Bluetooth: escribe como un teclado y termina con Enter; el campo entrega lo leído y
//   se limpia. El separador GS1 (FNC1) llega como Ctrl+] en muchas pistolas: se convierte en \x1D.
// - Cámara: el botón abre CameraScanDialog (solo con HTTPS).
// Enter no envía el formulario que lo contiene.
import PropTypes from 'prop-types';
import { forwardRef, useCallback, useState } from 'react';
import { CircularProgress, IconButton, InputAdornment, TextField, Tooltip } from '@mui/material';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import QrCodeScannerIcon from '@mui/icons-material/QrCodeScanner';
import CameraScanDialog from './CameraScanDialog';

const GS = '\u001D';

const BarcodeInput = forwardRef(function BarcodeInput(
  { onScan, label = 'Leer código de barras', helperText, disabled = false, busy = false, autoFocus = false, size = 'small' },
  ref
) {
  const [value, setValue] = useState('');
  const [camera, setCamera] = useState(false);

  const submit = (text) => {
    if (!text.trim()) return;
    setValue('');
    onScan(text);
  };

  const onDetected = useCallback(
    (text) => {
      setCamera(false);
      onScan(text);
    },
    [onScan]
  );

  const onKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit(value);
    } else if (e.ctrlKey && (e.key === ']' || e.code === 'BracketRight')) {
      e.preventDefault();
      setValue((current) => current + GS);
    }
  };

  return (
    <>
      <TextField
        inputRef={ref}
        fullWidth
        size={size}
        label={label}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        disabled={disabled}
        autoFocus={autoFocus}
        helperText={helperText}
        autoComplete="off"
        slotProps={{
          htmlInput: { inputMode: 'text', enterKeyHint: 'search', 'aria-label': label },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                {busy ? <CircularProgress size={20} aria-label="Buscando" /> : <QrCodeScannerIcon color="action" />}
              </InputAdornment>
            ),
            endAdornment: (
              <InputAdornment position="end">
                <Tooltip title="Leer con la cámara">
                  <span>
                    <IconButton edge="end" size="small" aria-label="Leer con la cámara" onClick={() => setCamera(true)} disabled={disabled}>
                      <PhotoCameraIcon />
                    </IconButton>
                  </span>
                </Tooltip>
              </InputAdornment>
            )
          }
        }}
      />
      <CameraScanDialog open={camera} onClose={() => setCamera(false)} onDetected={onDetected} />
    </>
  );
});

BarcodeInput.propTypes = {
  onScan: PropTypes.func.isRequired,
  label: PropTypes.string,
  helperText: PropTypes.node,
  disabled: PropTypes.bool,
  busy: PropTypes.bool,
  autoFocus: PropTypes.bool,
  size: PropTypes.oneOf(['small', 'medium'])
};

export default BarcodeInput;
