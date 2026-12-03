// Anular un documento de cobro: motivo del catálogo de su tipo (la cuenta, CHARGE_ACCOUNT_CANCEL; las notas,
// BILLING_NOTE_CANCEL) y, si es "Otro", una explicación. Conserva su número. La cuenta deja la venta libre
// para emitir otra (DESGLOSE_COBRO_ETAPA1, P8); la nota con devolución saca otra vez lo que volvió (ETAPA2, N5).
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
    getDocumentCancelReasonsAPI(document.type ?? 'CHARGE_ACCOUNT')
      .then(({ data }) => setReasons(data))
      .catch((err) => showError(apiErrorMessage(err, 'No se pudieron cargar los motivos.')));
  }, [document]);

  const reason = reasons.find((r) => r.trrId === trrId);
  const isNote = Boolean(document?.type) && document.type !== 'CHARGE_ACCOUNT';
  const noun = isNote ? 'nota' : 'cuenta de cobro';
  const submitText = isNote ? 'Anular nota' : 'Anular cuenta';
  const returnText = document?.creditKind === 'RETURN' ? ' Lo que volvió a existencias sale otra vez del inventario.' : '';
  const warning = isNote
    ? `La nota conserva su número y queda anulada; deja de corregir la cuenta ${document?.parentNumberText ?? ''}.${returnText}`
    : `La cuenta conserva su número y queda anulada. La venta ${document?.saleNumber} queda libre para emitir otra cuenta de cobro, con un número nuevo.`;
  const needsObservation = Boolean(reason?.requiresObservation);
  const valid = Boolean(reason) && (!needsObservation || observation.trim());

  const submit = async () => {
    setSaving(true);
    try {
      const { data } = await cancelDocumentAPI({ bdoId: document.bdoId, trrId, observation: observation.trim() || null }, key.current);
      showSuccess(data.message);
      onCancelled();
    } catch (err) {
      showError(apiErrorMessage(err, `No se pudo anular la ${noun}.`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(document)} onClose={(_e, r) => r !== 'backdropClick' && !saving && onClose()} fullWidth maxWidth="xs">
      <DialogTitle>Anular {document?.numberText}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Alert severity="warning">{warning}</Alert>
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
          {saving ? 'Anulando…' : submitText}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

CancelDocumentDialog.propTypes = {
  document: PropTypes.shape({
    bdoId: PropTypes.number,
    type: PropTypes.string,
    numberText: PropTypes.string,
    saleNumber: PropTypes.string,
    parentNumberText: PropTypes.string,
    creditKind: PropTypes.string
  }),
  onClose: PropTypes.func.isRequired,
  onCancelled: PropTypes.func.isRequired
};
