// Enviar una cuenta de cobro por correo (SPEC_NOTIFICACIONES, etapa B; DESGLOSE_CORREO_ETAPA_B, B4).
// Para: de 1 a 3 correos (Enter, coma o al salir del campo); copia a la empresa; el PDF va adjunto.
// Debajo, los envíos anteriores con su estado. El correo sale después de guardar (bandeja de salida,
// DEC-041): el estado puede tardar unos segundos en pasar a "Enviado".
import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import { Alert, Autocomplete, Box, Checkbox, Chip, Divider, FormControlLabel, Stack, TextField, Typography } from '@mui/material';
import { getDocumentEmailInfoAPI, sendDocumentEmailAPI } from 'api/requests/billingDocumentsApi';
import BaseDialog from 'ui-component/extended/BaseDialog';
import { fDateTime } from 'utils/formatDate';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

const MAX_RECIPIENTS = 3;
const STATE_COLORS = { PENDING: 'info', SENDING: 'info', SENT: 'success', FAILED: 'error' };

/** Revisión rápida en el navegador (el servidor valida de verdad): local@dominio.ext, sin espacios ni comas. */
const isEmail = (value) => {
  if (!value || value.length > 120 || /[\s,;]/.test(value)) return false;
  const parts = value.split('@');
  if (parts.length !== 2 || !parts[0]) return false;
  const domain = parts[1];
  const dot = domain.lastIndexOf('.');
  return dot > 0 && dot < domain.length - 1;
};

/** Agrega los correos de un texto ("a@x.co, b@x.co") a la lista, sin repetir. */
const addEmails = (list, text) => {
  const next = [...list];
  for (const part of String(text).split(/[,;\s]+/)) {
    const email = part.trim();
    if (email && !next.some((e) => e.toLowerCase() === email.toLowerCase())) next.push(email);
  }
  return next.slice(0, MAX_RECIPIENTS);
};

function EmailHistory({ history }) {
  if (!history.length) return null;
  return (
    <Stack spacing={1}>
      <Divider />
      <Typography variant="subtitle2">Envíos anteriores</Typography>
      {history.map((h) => (
        <Box key={h.emoId} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1 }}>
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                {h.to}
                {h.cc ? ` · copia ${h.cc}` : ''}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {fDateTime(h.sentAt ?? h.createdAt)}
                {h.createdByName ? ` · ${h.createdByName}` : ''}
                {h.preview ? ' · vista previa (no salió)' : ''}
              </Typography>
            </Box>
            <Chip size="small" color={STATE_COLORS[h.state] ?? 'default'} label={h.stateName} />
          </Stack>
          {h.state === 'FAILED' && h.lastError && (
            <Typography variant="caption" color="error" sx={{ display: 'block', mt: 0.5, overflowWrap: 'anywhere' }}>
              {h.attempts < 5 ? `Intento ${h.attempts} de 5; se reintenta solo. ` : 'Se agotaron los intentos. '}
              {h.lastError}
            </Typography>
          )}
        </Box>
      ))}
    </Stack>
  );
}

EmailHistory.propTypes = { history: PropTypes.array.isRequired };

export default function SendDocumentEmailDialog({ document, onClose, onSent }) {
  const [info, setInfo] = useState(null);
  const [to, setTo] = useState([]);
  const [input, setInput] = useState('');
  const [copyCompany, setCopyCompany] = useState(true);
  const [saving, setSaving] = useState(false);
  const key = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const open = Boolean(document);

  useEffect(() => {
    if (!document) return;
    key.current = newIdempotencyKey();
    setInfo(null);
    setTo([]);
    setInput('');
    setCopyCompany(true);
    getDocumentEmailInfoAPI(document.bdoId)
      .then(({ data }) => {
        setInfo(data);
        setTo(data.defaultTo);
      })
      .catch((err) => {
        showError(apiErrorMessage(err, 'No se pudieron cargar los datos del envío.'));
        closeRef.current();
      });
  }, [document]);

  const pending = input.trim();
  const recipients = pending ? addEmails(to, pending) : to;
  const invalid = recipients.filter((e) => !isEmail(e));
  const canSubmit = Boolean(info?.canSend) && recipients.length > 0 && invalid.length === 0;

  /** Una coma, punto y coma o espacio al final cierra el correo escrito y lo vuelve chip. */
  const handleInput = (_event, value) => {
    if (/[,;\s]$/.test(value)) {
      setTo(addEmails(to, value));
      setInput('');
    } else {
      setInput(value);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    try {
      const { data } = await sendDocumentEmailAPI(
        { bdoId: document.bdoId, to: recipients, copyCompany: Boolean(info.companyEmail) && copyCompany },
        key.current
      );
      showSuccess(data.message);
      onSent?.();
      onClose();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo enviar la cuenta de cobro.'));
    } finally {
      setSaving(false);
    }
  };

  let helperText = `Hasta ${MAX_RECIPIENTS} correos. Escribe uno y pulsa Enter o coma.`;
  if (invalid.length > 0) helperText = `Correo inválido: ${invalid.join(', ')}`;
  else if (info && !info.defaultTo.length) helperText += ' El cliente no tiene correo registrado.';

  let notice = null;
  if (info && info.state !== 'ISSUED')
    notice = <Alert severity="warning">Solo se envía una cuenta de cobro emitida. Esta está anulada.</Alert>;
  else if (info && !info.canSend)
    notice = (
      <Alert severity="error">
        El envío de correo no está configurado. Pide al administrador que configure la cuenta de correo del sistema.
      </Alert>
    );
  else if (info?.mailPreview)
    notice = <Alert severity="info">Modo de prueba: el correo no sale; queda guardado en el servidor para revisarlo.</Alert>;

  return (
    <BaseDialog
      open={open}
      title={`Enviar ${document?.numberText ?? ''} por correo`}
      onClose={onClose}
      onSubmit={submit}
      loading={open && !info}
      saving={saving}
      submitText="Enviar"
      savingText="Enviando…"
      hideSubmit={Boolean(info) && !info.canSend}
      fullScreenOnMobile
    >
      {info && (
        <Stack spacing={2}>
          {notice}
          {info.canSend && (
            <>
              <Autocomplete
                multiple
                freeSolo
                options={[]}
                value={to}
                inputValue={input}
                onInputChange={handleInput}
                onChange={(_e, value) => setTo(addEmails([], value.join(',')))}
                onBlur={() => {
                  if (pending) {
                    setTo(recipients);
                    setInput('');
                  }
                }}
                disabled={saving}
                renderValue={(value, getItemProps) =>
                  value.map((email, index) => {
                    const { key: itemKey, ...itemProps } = getItemProps({ index });
                    return <Chip key={itemKey} {...itemProps} size="small" label={email} color={isEmail(email) ? 'default' : 'error'} />;
                  })
                }
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Para"
                    required
                    type="email"
                    placeholder={to.length < MAX_RECIPIENTS ? 'correo@cliente.com' : ''}
                    error={invalid.length > 0}
                    helperText={helperText}
                  />
                )}
              />
              {info.companyEmail && (
                <FormControlLabel
                  control={<Checkbox checked={copyCompany} onChange={(e) => setCopyCompany(e.target.checked)} disabled={saving} />}
                  label={`Copia a la empresa (${info.companyEmail})`}
                  sx={{ '& .MuiFormControlLabel-label': { overflowWrap: 'anywhere' } }}
                />
              )}
              <Typography variant="body2" color="text.secondary">
                Se adjunta el PDF de la cuenta de cobro.
              </Typography>
            </>
          )}
          <EmailHistory history={info.history} />
        </Stack>
      )}
    </BaseDialog>
  );
}

SendDocumentEmailDialog.propTypes = {
  document: PropTypes.shape({ bdoId: PropTypes.number, numberText: PropTypes.string }),
  onClose: PropTypes.func.isRequired,
  onSent: PropTypes.func
};
