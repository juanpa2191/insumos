// Anular una venta despachada: motivo del catálogo (SALE_CANCEL) y, si es "Otro", una explicación. Las
// unidades vuelven al inventario en los mismos lotes y los seriales quedan otra vez en existencia.
import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import { cancelSaleAPI, getCancelReasonsAPI } from 'api/requests/salesApi';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

export default function CancelSaleDialog({ sale, onClose, onCancelled }) {
  const [reasons, setReasons] = useState([]);
  const [trrId, setTrrId] = useState('');
  const [observation, setObservation] = useState('');
  const [saving, setSaving] = useState(false);
  const key = useRef(null);

  useEffect(() => {
    if (!sale) return;
    key.current = newIdempotencyKey();
    setTrrId('');
    setObservation('');
    getCancelReasonsAPI()
      .then(({ data }) => setReasons(data))
      .catch((err) => showError(apiErrorMessage(err, 'No se pudieron cargar los motivos.')));
  }, [sale]);

  const reason = reasons.find((r) => r.trrId === trrId);
  const needsObservation = Boolean(reason?.requiresObservation);
  const valid = Boolean(reason) && (!needsObservation || observation.trim());

  const submit = async () => {
    setSaving(true);
    try {
      const { data } = await cancelSaleAPI({ salId: sale.salId, trrId, observation: observation.trim() || null }, key.current);
      showSuccess(data.message);
      onCancelled();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo anular la venta.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(sale)} onClose={(_e, r) => r !== 'backdropClick' && !saving && onClose()} fullWidth maxWidth="xs">
      <DialogTitle>Anular {sale?.number}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Alert severity="warning">
            Sus unidades vuelven al inventario en los mismos lotes. La venta queda anulada y no se puede editar ni despachar de nuevo.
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
          {saving ? 'Anulando…' : 'Anular venta'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

CancelSaleDialog.propTypes = {
  sale: PropTypes.shape({ salId: PropTypes.number, number: PropTypes.string }),
  onClose: PropTypes.func.isRequired,
  onCancelled: PropTypes.func.isRequired
};
