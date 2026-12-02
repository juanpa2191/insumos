// Anular una compra confirmada: motivo del catálogo y, si es "Otro", una explicación. Las unidades
// salen del inventario; si ya se vendieron, el servidor lo rechaza con el lote.
import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import { cancelPurchaseAPI, getCancelReasonsAPI } from 'api/requests/purchasesApi';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

export default function CancelPurchaseDialog({ purchase, onClose, onCancelled }) {
  const [reasons, setReasons] = useState([]);
  const [trrId, setTrrId] = useState('');
  const [observation, setObservation] = useState('');
  const [saving, setSaving] = useState(false);
  const key = useRef(null);

  useEffect(() => {
    if (!purchase) return;
    key.current = newIdempotencyKey();
    setTrrId('');
    setObservation('');
    getCancelReasonsAPI()
      .then(({ data }) => setReasons(data))
      .catch((err) => showError(apiErrorMessage(err, 'No se pudieron cargar los motivos.')));
  }, [purchase]);

  const reason = reasons.find((r) => r.trrId === trrId);
  const needsObservation = Boolean(reason?.requiresObservation);
  const valid = Boolean(reason) && (!needsObservation || observation.trim());

  const submit = async () => {
    setSaving(true);
    try {
      const { data } = await cancelPurchaseAPI({ purId: purchase.purId, trrId, observation: observation.trim() || null }, key.current);
      showSuccess(data.message);
      onCancelled();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo anular la compra.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(purchase)} onClose={(_e, r) => r !== 'backdropClick' && !saving && onClose()} fullWidth maxWidth="xs">
      <DialogTitle>Anular {purchase?.number}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Alert severity="warning">
            Sus unidades salen del inventario. La compra queda anulada y no se puede editar ni confirmar de nuevo.
          </Alert>
          <TextField select fullWidth required label="Motivo" value={trrId} onChange={(e) => setTrrId(e.target.value)}>
            {reasons.map((r) => (
              <MenuItem key={r.trrId} value={r.trrId}>
                {r.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            fullWidth
            multiline
            minRows={2}
            label={needsObservation ? 'Explicación' : 'Observación (opcional)'}
            required={needsObservation}
            value={observation}
            onChange={(e) => setObservation(e.target.value.slice(0, 500))}
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button color="inherit" onClick={onClose} disabled={saving}>
          Volver
        </Button>
        <Button variant="contained" color="error" onClick={submit} disabled={!valid || saving}>
          {saving ? 'Anulando…' : 'Anular compra'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

CancelPurchaseDialog.propTypes = {
  purchase: PropTypes.shape({ purId: PropTypes.number, number: PropTypes.string }),
  onClose: PropTypes.func.isRequired,
  onCancelled: PropTypes.func.isRequired
};
