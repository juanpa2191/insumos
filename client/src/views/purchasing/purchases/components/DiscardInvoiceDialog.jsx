// Descartar una factura que llegó por correo (SPEC_FACTURAS_CORREO): motivo del catálogo y, si es "Otro",
// una explicación. Se puede reabrir después.
import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import { discardReceivedInvoiceAPI, getDiscardReasonsAPI } from 'api/requests/receivedInvoicesApi';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

export default function DiscardInvoiceDialog({ invoice, onClose, onDiscarded }) {
  const [reasons, setReasons] = useState([]);
  const [trrId, setTrrId] = useState('');
  const [observation, setObservation] = useState('');
  const [saving, setSaving] = useState(false);
  const key = useRef(null);

  useEffect(() => {
    if (!invoice) return;
    key.current = newIdempotencyKey();
    setTrrId('');
    setObservation('');
    getDiscardReasonsAPI()
      .then(({ data }) => setReasons(data))
      .catch((err) => showError(apiErrorMessage(err, 'No se pudieron cargar los motivos.')));
  }, [invoice]);

  const reason = reasons.find((r) => r.trrId === trrId);
  const needsObservation = Boolean(reason?.requiresObservation);
  const valid = Boolean(reason) && (!needsObservation || observation.trim());

  const submit = async () => {
    setSaving(true);
    try {
      const { data } = await discardReceivedInvoiceAPI(
        { rinId: invoice.rinId, trrId, observation: observation.trim() || null },
        key.current
      );
      showSuccess(data.message);
      onDiscarded();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo descartar la factura.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(invoice)} onClose={(_e, r) => r !== 'backdropClick' && !saving && onClose()} fullWidth maxWidth="xs">
      <DialogTitle>Descartar la factura {invoice?.invoiceNumber}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Alert severity="info">No se registra como compra ni toca el inventario. La puedes reabrir después.</Alert>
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
          {saving ? 'Descartando…' : 'Descartar'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

DiscardInvoiceDialog.propTypes = {
  invoice: PropTypes.shape({ rinId: PropTypes.number, invoiceNumber: PropTypes.string }),
  onClose: PropTypes.func.isRequired,
  onDiscarded: PropTypes.func.isRequired
};
