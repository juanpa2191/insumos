// Detalle de un pago: datos, facturas que cubrió y soportes. Las fotos se ven aquí mismo; los PDF se
// descargan. Agregar o quitar soportes y anular, según `allowedActions` del servidor y los permisos.
import PropTypes from 'prop-types';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  Stack,
  Typography,
  useMediaQuery
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import DeleteIcon from '@mui/icons-material/DeleteOutlined';
import ImageIcon from '@mui/icons-material/ImageOutlined';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdfOutlined';
import {
  deletePaymentAttachmentAPI,
  getPaymentAttachmentAPI,
  getSupplierPaymentAPI,
  uploadPaymentAttachmentAPI
} from 'api/requests/supplierPaymentsApi';
import useCanDo from 'hooks/useCanDo';
import useConfirm from 'hooks/useConfirm';
import { blobErrorMessage, saveBlobResponse } from 'utils/download';
import { fDateOnly, fDateTime } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import { fileSizeText, MAX_ATTACHMENTS } from '../paymentOptions';
import AttachmentButtons from './AttachmentButtons';
import CancelPaymentDialog from './CancelPaymentDialog';

function Info({ label, children }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" component="div">
        {label}
      </Typography>
      <Typography variant="body2" component="div" sx={{ overflowWrap: 'anywhere' }}>
        {children}
      </Typography>
    </Box>
  );
}

Info.propTypes = { label: PropTypes.string.isRequired, children: PropTypes.node };

const PaymentDetailDialog = forwardRef(function PaymentDetailDialog({ onChanged }, ref) {
  const canDo = useCanDo();
  const confirm = useConfirm();
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const [open, setOpen] = useState(false);
  const [payment, setPayment] = useState(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const [preview, setPreview] = useState(null);
  const shown = useRef(null);

  const load = async (spmId) => {
    try {
      const { data } = await getSupplierPaymentAPI(spmId);
      if (shown.current === spmId) setPayment(data);
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo cargar el pago.'));
      setOpen(false);
    }
  };

  useImperativeHandle(ref, () => ({
    show(row) {
      shown.current = row.spmId;
      setPayment(null);
      setOpen(true);
      load(row.spmId);
    }
  }));

  // La URL de la foto se libera al cerrarla o al cambiar de foto.
  useEffect(() => () => preview && URL.revokeObjectURL(preview.url), [preview]);

  const canAttach = Boolean(payment?.allowedActions.includes('attach')) && canDo('purchasing.supplierPayments.create');
  const canCancel = Boolean(payment?.allowedActions.includes('cancel')) && canDo('purchasing.supplierPayments.cancel');

  const refresh = () => {
    onChanged();
    return load(payment.spmId);
  };

  const view = async (attachment) => {
    setBusy(true);
    try {
      const response = await getPaymentAttachmentAPI(attachment.spfId);
      if (attachment.mime === 'application/pdf') saveBlobResponse(response, attachment.name);
      else setPreview({ url: URL.createObjectURL(response.data), name: attachment.name });
    } catch (err) {
      showError(await blobErrorMessage(err, 'No se pudo abrir el soporte.'));
    } finally {
      setBusy(false);
    }
  };

  const add = async (files) => {
    setBusy(true);
    let added = 0;
    for (const file of files) {
      try {
        await uploadPaymentAttachmentAPI({ spmId: payment.spmId, name: file.name, blob: file.blob }, file.id);
        added += 1;
      } catch (err) {
        showError(`${file.name}: ${apiErrorMessage(err, 'no se pudo subir.')}`);
      }
    }
    if (added) {
      showSuccess(added === 1 ? 'Soporte agregado.' : `${added} soportes agregados.`);
      await refresh();
    }
    setBusy(false);
  };

  const remove = async (attachment) => {
    const ok = await confirm({ title: `¿Quitar ${attachment.name}?`, message: 'La acción queda registrada.', confirmText: 'Quitar' });
    if (!ok) return;
    setBusy(true);
    try {
      showSuccess((await deletePaymentAttachmentAPI(attachment.spfId)).data.message);
      await refresh();
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo quitar el soporte.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog open={open} onClose={() => !busy && setOpen(false)} fullScreen={isMobile} fullWidth maxWidth="sm">
        <DialogTitle sx={{ pr: 6 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <span>Pago {payment?.number}</span>
            {payment && <Chip size="small" color={payment.state === 'REGISTERED' ? 'success' : 'default'} label={payment.stateName} />}
          </Stack>
          <IconButton aria-label="Cerrar" onClick={() => setOpen(false)} disabled={busy} sx={{ position: 'absolute', right: 12, top: 12 }}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ p: { xs: 2, sm: 3 } }}>
          {payment ? (
            <Stack spacing={2}>
              {payment.cancellation && (
                <Alert severity="warning">
                  Anulado por {payment.cancellation.createdByName} el {fDateTime(payment.cancellation.createdAt)}:{' '}
                  {payment.cancellation.reasonName}
                  {payment.cancellation.observation && `. ${payment.cancellation.observation}`}
                </Alert>
              )}
              <Grid container spacing={2}>
                <Grid size={{ xs: 12 }}>
                  <Info label="Proveedor">{payment.supplierName}</Info>
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Info label="Valor">
                    <Typography variant="h5" component="span">
                      {fMoneyText(payment.amount)}
                    </Typography>
                  </Info>
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Info label="Fecha del pago">{fDateOnly(payment.date)}</Info>
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Info label="Medio de pago">{payment.methodName}</Info>
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Info label="Comprobante">{payment.reference ?? '—'}</Info>
                </Grid>
                {payment.notes && (
                  <Grid size={{ xs: 12 }}>
                    <Info label="Observaciones">{payment.notes}</Info>
                  </Grid>
                )}
                <Grid size={{ xs: 12 }}>
                  <Info label="Registrado por">
                    {payment.createdByName}, {fDateTime(payment.createdAt)}
                  </Info>
                </Grid>
              </Grid>

              <Divider />
              <Typography variant="subtitle1">Facturas ({payment.invoices.length})</Typography>
              <Stack spacing={1}>
                {payment.invoices.map((invoice) => (
                  <Stack key={invoice.purId} direction="row" spacing={1} sx={{ justifyContent: 'space-between' }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                        {invoice.invoiceNumber}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {invoice.number}
                      </Typography>
                    </Box>
                    <Typography variant="body2">{fMoneyText(invoice.amount)}</Typography>
                  </Stack>
                ))}
              </Stack>

              <Divider />
              <Typography variant="subtitle1">Soportes ({payment.attachments.length})</Typography>
              {!payment.attachments.length && <Typography color="text.secondary">Este pago no tiene soportes.</Typography>}
              <Stack spacing={1}>
                {payment.attachments.map((attachment) => (
                  <Stack key={attachment.spfId} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Button
                      color="inherit"
                      onClick={() => view(attachment)}
                      disabled={busy}
                      startIcon={attachment.mime === 'application/pdf' ? <PictureAsPdfIcon /> : <ImageIcon />}
                      sx={{ flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'flex-start', textAlign: 'left', textTransform: 'none' }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                          {attachment.name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {fileSizeText(attachment.size)} · {attachment.createdByName}
                        </Typography>
                      </Box>
                    </Button>
                    {canAttach && (
                      <IconButton color="error" aria-label={`Quitar ${attachment.name}`} disabled={busy} onClick={() => remove(attachment)}>
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>
                ))}
              </Stack>
              {canAttach && <AttachmentButtons room={MAX_ATTACHMENTS - payment.attachments.length} disabled={busy} onPick={add} />}
            </Stack>
          ) : (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
              <CircularProgress aria-label="Cargando" />
            </Box>
          )}
        </DialogContent>
        {canCancel && (
          <DialogActions sx={{ px: 3, py: 2 }}>
            <Button color="error" disabled={busy} onClick={() => setCancelling(payment)}>
              Anular pago
            </Button>
          </DialogActions>
        )}
      </Dialog>

      <CancelPaymentDialog
        payment={cancelling}
        onClose={() => setCancelling(null)}
        onCancelled={() => {
          setCancelling(null);
          refresh();
        }}
      />

      <Dialog open={Boolean(preview)} onClose={() => setPreview(null)} fullScreen={isMobile} maxWidth="lg">
        <DialogTitle sx={{ pr: 6, overflowWrap: 'anywhere' }}>
          {preview?.name}
          <IconButton aria-label="Cerrar la foto" onClick={() => setPreview(null)} sx={{ position: 'absolute', right: 12, top: 12 }}>
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ p: 1, textAlign: 'center' }}>
          {preview && <Box component="img" src={preview.url} alt={`Soporte ${preview.name}`} sx={{ maxWidth: '100%', height: 'auto' }} />}
        </DialogContent>
      </Dialog>
    </>
  );
});

PaymentDetailDialog.propTypes = { onChanged: PropTypes.func.isRequired };

export default PaymentDetailDialog;
