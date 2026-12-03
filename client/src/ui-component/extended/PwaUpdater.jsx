// Registro del service worker de la PWA y aviso de versión nueva (DEC-042, docs/specs/DESGLOSE_PWA.md, T3).
// registerType 'prompt': la versión nueva se aplica solo cuando el usuario pulsa "Actualizar"; nunca recarga sola.
import { useEffect } from 'react';
import { Box, Button, Typography } from '@mui/material';
import { toast } from 'react-toastify';
import { useRegisterSW } from 'virtual:pwa-register/react';

const UPDATE_TOAST_ID = 'pwa-update';
const UPDATE_CHECK_MS = 60 * 60 * 1000;

// Una sola búsqueda periódica por página, aunque StrictMode monte el componente dos veces.
let updateTimer = null;

const scheduleUpdateChecks = (_swUrl, registration) => {
  if (!registration || updateTimer) return;
  updateTimer = setInterval(() => {
    registration.update().catch(() => {
      // Sin conexión o servidor caído: se intenta en la próxima vuelta.
    });
  }, UPDATE_CHECK_MS);
};

function UpdateMessage({ onUpdate }) {
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
      <Typography variant="body2" sx={{ flex: '1 1 160px' }}>
        Hay una versión nueva de la aplicación.
      </Typography>
      <Button variant="contained" size="small" onClick={onUpdate}>
        Actualizar
      </Button>
    </Box>
  );
}

export default function PwaUpdater() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker
  } = useRegisterSW({ onRegisteredSW: scheduleUpdateChecks });

  useEffect(() => {
    if (!needRefresh || toast.isActive(UPDATE_TOAST_ID)) return;
    toast.info(<UpdateMessage onUpdate={() => updateServiceWorker(true)} />, {
      toastId: UPDATE_TOAST_ID,
      autoClose: false,
      closeOnClick: false,
      draggable: false
    });
  }, [needRefresh, updateServiceWorker]);

  return null;
}
