// Anular un pago a un proveedor: motivo del catálogo y, si es "Otro", una explicación. Sus facturas
// recuperan el saldo.
import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import { cancelSupplierPaymentAPI, getPaymentCancelReasonsAPI } from 'api/requests/supplierPaymentsApi';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

export default function CancelPaymentDialog({ payment, onClose, onCancelled }) {
  const [reasons, setReasons] = useState([]);
  const [trrId, setTrrId] = useState('');
  const [observation, setObservation] = useState('');
  const [saving, setSaving] = useState(false);
  const key = useRef(null);

  useEffect(() => {
    if (!payment) return;
    key.current = newIdempotencyKey();
    setTrrId('');
    setObservation('');
    getPaymentCancelReasonsAPI()
      .then(({ data }) => setReasons(data))
      .catch((err) => showError(apiErrorMessage(err, 'No se pudieron cargar los motivos.')));
  }, [payment]);

  const reason = reasons.find((item) => item.trrId === trrId);
  const needsObservation = Boolean(reason?.requiresObservation);
  const valid = Boolean(reason) && (!needsObservation || observation.trim());

  const submit = async () => {
    setSaving(true);
    try {
      const { data } = await cancelSupplierPaymentAPI(
        { spmId: payment.spmId, trrId, observation: observation.trim() || null },
        key.current
      );
      showSuccess(data.message);
      onCancelled();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo anular el pago.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(payment)} onClose={(_e, r) => r !== 'backdropClick' && !saving && onClose()} fullWidth maxWidth="xs">
      <DialogTitle>Anular {payment?.number}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Alert severity="warning">Las facturas de este pago vuelven a deber su valor. El pago anulado no se puede recuperar.</Alert>
          <TextField select fullWidth required label="Motivo" value={trrId} onChange={(e) => setTrrId(e.target.value)}>
            {reasons.map((item) => (
              <MenuItem key={item.trrId} value={item.trrId}>
                {item.name}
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
          {saving ? 'Anulando…' : 'Anular pago'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

CancelPaymentDialog.propTypes = {
  payment: PropTypes.shape({ spmId: PropTypes.number, number: PropTypes.string }),
  onClose: PropTypes.func.isRequired,
  onCancelled: PropTypes.func.isRequired
};
