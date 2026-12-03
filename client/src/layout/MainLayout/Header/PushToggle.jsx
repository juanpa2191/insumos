// Interruptor "Avisos en este dispositivo" del panel de la campana (DESGLOSE_NOTIFICACIONES_ETAPA_F, F12).
// Activar pide el permiso del navegador: va siempre en el clic del usuario (Safari no lo pide de otra forma).
import { useEffect, useState } from 'react';
import { Box, CircularProgress, FormControlLabel, Stack, Switch, Typography } from '@mui/material';
import useAuth from 'hooks/useAuth';
import { disablePush, enablePush, getPushState, PUSH_STATES } from 'services/PushService';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

const HINTS = {
  [PUSH_STATES.NEEDS_INSTALL]: 'En iPhone o iPad, agrega la app a la pantalla de inicio (Compartir → Agregar a inicio) y ábrela desde ahí para recibir avisos.',
  [PUSH_STATES.UNSUPPORTED]: 'Este navegador no admite avisos del sistema.',
  [PUSH_STATES.DENIED]: 'Los avisos están bloqueados para este sitio. Permítelos en la configuración del navegador y vuelve a intentarlo.',
  [PUSH_STATES.OFF]: 'Recibe los avisos aunque la app esté cerrada.',
  [PUSH_STATES.ON]: 'Recibes los avisos aunque la app esté cerrada.'
};

export default function PushToggle() {
  const { user } = useAuth();
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getPushState(user?.useId)
      .then((value) => active && setState(value))
      .catch(() => active && setState(PUSH_STATES.SERVER_OFF)); // sin configuración no se ofrece
    return () => {
      active = false;
    };
  }, [user?.useId]);

  // Sin configuración en el servidor, o mientras se averigua, no se muestra nada.
  if (!state || state === PUSH_STATES.SERVER_OFF) return null;

  const switchable = state === PUSH_STATES.ON || state === PUSH_STATES.OFF || state === PUSH_STATES.DENIED;

  const toggle = async (event) => {
    const turnOn = event.target.checked;
    setBusy(true);
    try {
      const next = turnOn ? await enablePush(user.useId) : await disablePush();
      setState(next);
      if (next === PUSH_STATES.ON) showSuccess('Avisos activados en este dispositivo.');
      else if (!turnOn) showSuccess('Avisos desactivados en este dispositivo.');
    } catch (err) {
      showError(apiErrorMessage(err, turnOn ? 'No se pudieron activar los avisos en este dispositivo.' : 'No se pudieron desactivar los avisos.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ px: 2, py: 1, borderBottom: 1, borderColor: 'divider', bgcolor: 'action.hover' }}>
      {switchable ? (
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
          <FormControlLabel
            sx={{ flex: 1, mr: 0 }}
            control={<Switch checked={state === PUSH_STATES.ON} onChange={toggle} disabled={busy} />}
            label={<Typography variant="subtitle2">Avisos en este dispositivo</Typography>}
          />
          {busy && <CircularProgress size={20} aria-label="Guardando" />}
        </Stack>
      ) : (
        <Typography variant="subtitle2">Avisos en este dispositivo</Typography>
      )}
      <Typography variant="caption" color="text.secondary" component="p">
        {HINTS[state]}
      </Typography>
    </Box>
  );
}
