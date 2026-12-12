// Detalle de una compra (solo lectura): encabezado, líneas, totales e historial, con las acciones que
// admite su estado (`allowedActions` del servidor) cruzadas con los permisos.
import PropTypes from 'prop-types';
import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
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
import { confirmPurchaseAPI, deletePurchaseAPI, getPurchaseAPI } from 'api/requests/purchasesApi';
import useCanDo from 'hooks/useCanDo';
import useConfirm from 'hooks/useConfirm';
import { fDateOnly, fDateTime } from 'utils/formatDate';
import { fMoneyText, fPercentText } from 'utils/formatMoney';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import { identityText } from 'utils/lotIdentity';
import CancelPurchaseDialog from './CancelPurchaseDialog';
import PurchaseStateChip from './PurchaseStateChip';

function Info({ label, children }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" component="div">
        {label}
      </Typography>
      <Box sx={{ typography: 'body2', overflowWrap: 'anywhere' }}>{children || '—'}</Box>
    </Box>
  );
}

Info.propTypes = { label: PropTypes.string.isRequired, children: PropTypes.node };

const PurchaseDetailDialog = forwardRef(function PurchaseDetailDialog({ onChanged, onEdit }, ref) {
  const canDo = useCanDo();
  const confirm = useConfirm();
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const [purchase, setPurchase] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const confirmKey = useRef(null);

  const load = async (purId) => {
    setPurchase(null);
    try {
      setPurchase((await getPurchaseAPI(purId)).data);
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo cargar la compra.'));
      setOpen(false);
    }
  };

  useImperativeHandle(ref, () => ({
    show(row) {
      confirmKey.current = newIdempotencyKey();
      setOpen(true);
      load(row.purId);
    }
  }));

  const allows = (action) => purchase?.allowedActions.includes(action);
  const can = {
    edit: allows('edit') && canDo('purchasing.purchases.create'),
    delete: allows('delete') && canDo('purchasing.purchases.delete'),
    confirm: allows('confirm') && canDo('purchasing.purchases.confirm'),
    cancel: allows('cancel') && canDo('purchasing.purchases.cancel')
  };

  const run = async (request, fallback) => {
    setBusy(true);
    try {
      const { data } = await request();
      showSuccess(data.message);
      onChanged();
      return true;
    } catch (err) {
      showError(apiErrorMessage(err, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const onConfirm = async () => {
    const ok = await confirm({
      title: `¿Confirmar ${purchase.number}?`,
      message:
        'La mercancía entra al inventario con sus lotes y queda el costo de cada producto con este proveedor. Después solo se puede anular.',
      confirmText: 'Confirmar'
    });
    if (ok && (await run(() => confirmPurchaseAPI(purchase.purId, confirmKey.current), 'No se pudo confirmar la compra.')))
      load(purchase.purId);
  };

  const onDelete = async () => {
    const ok = await confirm({
      title: `¿Eliminar el borrador ${purchase.number}?`,
      message: 'La acción queda registrada.',
      confirmText: 'Eliminar'
    });
    if (ok && (await run(() => deletePurchaseAPI(purchase.purId), 'No se pudo eliminar el borrador.'))) setOpen(false);
  };

  return (
    <Dialog open={open} onClose={() => !busy && setOpen(false)} fullScreen={isMobile} fullWidth maxWidth="md">
      <DialogTitle sx={{ pr: 6 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <span>Compra {purchase?.number}</span>
          {purchase && <PurchaseStateChip state={purchase.state} name={purchase.stateName} />}
        </Stack>
        <IconButton aria-label="Cerrar" onClick={() => setOpen(false)} disabled={busy} sx={{ position: 'absolute', right: 12, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ p: { xs: 2, sm: 3 } }}>
        {purchase ? (
          <Stack spacing={2}>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Info label="Proveedor">
                  {purchase.supplierName}
                  <Typography variant="caption" color="text.secondary" component="div">
                    {purchase.supplierDocument}
                  </Typography>
                </Info>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Info label="Factura">{purchase.invoiceNumber}</Info>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Info label="Fecha de pago">{fDateOnly(purchase.invoiceDate)}</Info>
              </Grid>
              {purchase.notes && (
                <Grid size={{ xs: 12 }}>
                  <Info label="Observaciones">{purchase.notes}</Info>
                </Grid>
              )}
            </Grid>

            <Divider />
            <Typography variant="subtitle1">Productos ({purchase.lines.length})</Typography>
            <Stack spacing={1}>
              {purchase.lines.map((line) => (
                <Card key={line.pulId} variant="outlined">
                  <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
                    <Typography variant="subtitle2" sx={{ overflowWrap: 'anywhere' }}>
                      {line.productCode} · {line.productName}
                    </Typography>
                    <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 2, rowGap: 0.5, mt: 0.5 }}>
                      <Typography variant="body2">
                        {line.quantity} × {fMoneyText(line.unitCost)}
                      </Typography>
                      {line.discountPercent !== '0.00' && (
                        <Typography variant="body2" color="text.secondary">
                          Dcto. {fPercentText(line.discountPercent)} (−{fMoneyText(line.discount)})
                        </Typography>
                      )}
                      <Typography variant="body2" color="text.secondary">
                        IVA {fPercentText(line.vatRate)}
                      </Typography>
                      {line.lotNumber && <Typography variant="body2">Lote {line.lotNumber}</Typography>}
                      {line.expiryDate && <Typography variant="body2">Vence {fDateOnly(line.expiryDate)}</Typography>}
                      <Typography variant="body2" sx={{ ml: 'auto', fontWeight: 600 }}>
                        {fMoneyText(line.total)}
                      </Typography>
                    </Stack>
                    {identityText(line) && (
                      <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>
                        {identityText(line)}
                      </Typography>
                    )}
                    {line.serials.length > 0 && (
                      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
                        {line.serials.map((s) => (
                          <Chip key={s} size="small" label={s} />
                        ))}
                      </Stack>
                    )}
                  </CardContent>
                </Card>
              ))}
            </Stack>
            <Stack sx={{ alignItems: 'flex-end' }}>
              <Typography variant="body2" color="text.secondary">
                Subtotal {fMoneyText(purchase.subtotal)}
                {purchase.discount !== '0.00' && ` · Dcto. compra ${fPercentText(purchase.discountPercent)} −${fMoneyText(purchase.discount)}`} · IVA{' '}
                {fMoneyText(purchase.vat)}
              </Typography>
              <Typography variant="h4" component="p">
                Total {fMoneyText(purchase.total)}
              </Typography>
            </Stack>

            {purchase.history.length > 0 && (
              <>
                <Divider />
                <Typography variant="subtitle1">Historial</Typography>
                <Stack spacing={1}>
                  {purchase.history.map((h) => (
                    <Box key={`${h.action}-${h.createdAt}`}>
                      <Typography variant="body2">
                        {h.actionName} · {h.toStateName}
                        {h.reasonName && ` · ${h.reasonName}`}
                      </Typography>
                      {h.observation && (
                        <Typography variant="body2" color="text.secondary">
                          {h.observation}
                        </Typography>
                      )}
                      <Typography variant="caption" color="text.secondary">
                        {h.createdByName} · {fDateTime(h.createdAt)}
                      </Typography>
                    </Box>
                  ))}
                </Stack>
              </>
            )}
          </Stack>
        ) : (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
            <CircularProgress aria-label="Cargando" />
          </Box>
        )}
      </DialogContent>
      {purchase && (can.edit || can.delete || can.confirm || can.cancel) && (
        <Stack direction={{ xs: 'column-reverse', sm: 'row' }} spacing={1} sx={{ justifyContent: 'flex-end', px: { xs: 2, sm: 3 }, py: 2 }}>
          {can.delete && (
            <Button color="error" onClick={onDelete} disabled={busy}>
              Eliminar borrador
            </Button>
          )}
          {can.cancel && (
            <Button color="error" variant="outlined" onClick={() => setCancelling(purchase)} disabled={busy}>
              Anular
            </Button>
          )}
          {can.edit && (
            <Button
              variant="outlined"
              onClick={() => {
                setOpen(false);
                onEdit(purchase);
              }}
              disabled={busy}
            >
              Editar
            </Button>
          )}
          {can.confirm && (
            <Button variant="contained" onClick={onConfirm} disabled={busy}>
              {busy ? 'Confirmando…' : 'Confirmar'}
            </Button>
          )}
        </Stack>
      )}
      <CancelPurchaseDialog
        purchase={cancelling}
        onClose={() => setCancelling(null)}
        onCancelled={() => {
          setCancelling(null);
          onChanged();
          load(purchase.purId);
        }}
      />
    </Dialog>
  );
});

PurchaseDetailDialog.propTypes = { onChanged: PropTypes.func.isRequired, onEdit: PropTypes.func.isRequired };

export default PurchaseDetailDialog;
