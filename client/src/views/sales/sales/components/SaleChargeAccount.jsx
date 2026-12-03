// Cuenta de cobro de una venta despachada (SPEC_COBRO): si la tiene, su número, "Descargar PDF", sus notas
// crédito y débito con el total neto, y "Nota crédito" / "Nota débito" (DESGLOSE_COBRO_ETAPA2); si no,
// "Emitir cuenta de cobro" (con el permiso), que emite y descarga el PDF. Con el permiso, "Enviar por
// correo" (SPEC_NOTIFICACIONES, etapa B).
import PropTypes from 'prop-types';
import { useCallback, useEffect, useState } from 'react';
import { Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import EmailIcon from '@mui/icons-material/Email';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutline';
import { getDocumentAPI } from 'api/requests/billingDocumentsApi';
import useCanDo from 'hooks/useCanDo';
import { fMoneyText } from 'utils/formatMoney';
import useChargeAccount from 'views/billing/documents/useChargeAccount';
import NoteDialog from 'views/billing/documents/components/NoteDialog';
import SendDocumentEmailDialog from 'views/billing/documents/components/SendDocumentEmailDialog';

const NOTE_COLORS = { ISSUED: 'success', DRAFT: 'warning', CANCELLED: 'default' };

export default function SaleChargeAccount({ sale, disabled = false, onIssued }) {
  const canDo = useCanDo();
  const { busy, issue, downloadPdf } = useChargeAccount();
  const [emailing, setEmailing] = useState(null);
  const [noteTarget, setNoteTarget] = useState(null);
  const [detail, setDetail] = useState(null);
  const account = sale.chargeAccount;
  const canView = canDo('billing.documents.view');
  const accountId = account?.bdoId;

  const loadDetail = useCallback(() => {
    if (!accountId || !canView) return;
    getDocumentAPI(accountId)
      .then(({ data }) => setDetail(data))
      .catch(() => setDetail(null));
  }, [accountId, canView]);

  useEffect(() => {
    setDetail(null);
    loadDetail();
  }, [loadDetail]);

  if (sale.state !== 'DISPATCHED') return null;
  if (!account && !canDo('billing.documents.issue')) return null;
  const fullOnPhone = { width: { xs: '100%', sm: 'auto' } };
  const canNote = canDo('billing.documents.saveNote') && account?.state === 'ISSUED';
  const notes = detail?.notes ?? [];
  const accountRef = account ? { bdoId: account.bdoId, numberText: account.numberText } : null;

  return (
    <Card variant="outlined">
      <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' } }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flex: 1, minWidth: 0 }}>
            <ReceiptLongIcon color="primary" />
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="subtitle2">{account ? `Cuenta de cobro ${account.numberText}` : 'Sin cuenta de cobro'}</Typography>
              <Typography variant="caption" color="text.secondary">
                {account
                  ? 'Emitida. Para corregir valores o registrar una devolución, haz una nota crédito o débito; para rehacerla, anúlala en Documentos de cobro.'
                  : 'Emítela para enviarle al cliente el PDF.'}
              </Typography>
            </Box>
          </Stack>
          {account ? (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={fullOnPhone}>
              {canDo('billing.documents.sendEmail') && account.state === 'ISSUED' && (
                <Button variant="outlined" startIcon={<EmailIcon />} onClick={() => setEmailing(account)} sx={fullOnPhone}>
                  Enviar por correo
                </Button>
              )}
              <Button
                variant="outlined"
                startIcon={<PictureAsPdfIcon />}
                onClick={() => downloadPdf(account.bdoId, account.numberText)}
                disabled={busy}
                sx={fullOnPhone}
              >
                {busy ? 'Generando…' : 'Descargar PDF'}
              </Button>
            </Stack>
          ) : (
            <Button
              variant="contained"
              startIcon={<ReceiptLongIcon />}
              onClick={async () => {
                if (await issue(sale)) onIssued();
              }}
              disabled={busy || disabled}
              sx={fullOnPhone}
            >
              {busy ? 'Emitiendo…' : 'Emitir cuenta de cobro'}
            </Button>
          )}
        </Stack>

        {account && (notes.length > 0 || canNote) && (
          <Box sx={{ mt: 1.5, pt: 1.5, borderTop: 1, borderColor: 'divider' }}>
            {notes.length > 0 && (
              <>
                <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                  <Typography variant="caption" color="text.secondary">
                    Notas:
                  </Typography>
                  {notes.map((n) => (
                    <Chip
                      key={n.bdoId}
                      size="small"
                      color={NOTE_COLORS[n.state]}
                      variant={n.state === 'CANCELLED' ? 'outlined' : 'filled'}
                      label={[n.numberText, fMoneyText(n.total), n.state === 'CANCELLED' ? n.stateName : null].filter(Boolean).join(' · ')}
                      onClick={n.state === 'DRAFT' ? undefined : () => downloadPdf(n.bdoId, n.numberText)}
                    />
                  ))}
                </Stack>
                <Typography variant="body2" sx={{ mt: 1 }}>
                  Total con las notas emitidas: <strong>{fMoneyText(detail.netTotal)}</strong>
                </Typography>
              </>
            )}
            {canNote && (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: notes.length ? 1.5 : 0 }}>
                <Button
                  variant="outlined"
                  startIcon={<RemoveCircleOutlineIcon />}
                  onClick={() => setNoteTarget({ type: 'CREDIT_NOTE', account: accountRef })}
                  sx={fullOnPhone}
                >
                  Nota crédito
                </Button>
                <Button
                  variant="outlined"
                  startIcon={<AddCircleOutlineIcon />}
                  onClick={() => setNoteTarget({ type: 'DEBIT_NOTE', account: accountRef })}
                  sx={fullOnPhone}
                >
                  Nota débito
                </Button>
              </Stack>
            )}
          </Box>
        )}
      </CardContent>
      <SendDocumentEmailDialog document={emailing} onClose={() => setEmailing(null)} />
      <NoteDialog
        target={noteTarget}
        onClose={() => setNoteTarget(null)}
        onSaved={(result) => {
          setNoteTarget(null);
          loadDetail();
          onIssued();
          if (result.issued) downloadPdf(result.bdoId, result.numberText);
        }}
      />
    </Card>
  );
}

SaleChargeAccount.propTypes = {
  sale: PropTypes.shape({
    salId: PropTypes.number,
    number: PropTypes.string,
    state: PropTypes.string,
    chargeAccount: PropTypes.shape({ bdoId: PropTypes.number, numberText: PropTypes.string, state: PropTypes.string })
  }).isRequired,
  disabled: PropTypes.bool,
  onIssued: PropTypes.func.isRequired
};
