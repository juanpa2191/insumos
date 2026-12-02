// Anular una cuenta de cobro: motivo del catálogo (CHARGE_ACCOUNT_CANCEL) y, si es "Otro", una
// explicación. Conserva su número; la venta queda libre para emitir otra (DESGLOSE_COBRO_ETAPA1, P8).
import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import { cancelDocumentAPI, getDocumentCancelReasonsAPI } from 'api/requests/billingDocumentsApi';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

export default function CancelDocumentDialog({ document, onClose, onCancelled }) {
  const [reasons, setReasons] = useState([]);
  const [trrId, setTrrId] = useState('');
  const [observation, setObservation] = useState('');
  const [saving, setSaving] = useState(false);
  const key = useRef(null);

  useEffect(() => {
    if (!document) return;
    key.current = newIdempotencyKey();
    setTrrId('');
    setObservation('');
    getDocumentCancelReasonsAPI()
      .then(({ data }) => setReasons(data))
      .catch((err) => showError(apiErrorMessage(err, 'No se pudieron cargar los motivos.')));
  }, [document]);

  const reason = reasons.find((r) => r.trrId === trrId);
  const needsObservation = Boolean(reason?.requiresObservation);
  const valid = Boolean(reason) && (!needsObservation || observation.trim());

  const submit = async () => {
    setSaving(true);
    try {
      const { data } = await cancelDocumentAPI({ bdoId: document.bdoId, trrId, observation: observation.trim() || null }, key.current);
      showSuccess(data.message);
      onCancelled();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo anular la cuenta de cobro.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(document)} onClose={(_e, r) => r !== 'backdropClick' && !saving && onClose()} fullWidth maxWidth="xs">
      <DialogTitle>Anular {document?.numberText}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Alert severity="warning">
            La cuenta conserva su número y queda anulada. La venta {document?.saleNumber} queda libre para emitir otra cuenta de cobro, con un número nuevo.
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
          {saving ? 'Anulando…' : 'Anular cuenta'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

CancelDocumentDialog.propTypes = {
  document: PropTypes.shape({ bdoId: PropTypes.number, numberText: PropTypes.string, saleNumber: PropTypes.string }),
  onClose: PropTypes.func.isRequired,
  onCancelled: PropTypes.func.isRequired
};
