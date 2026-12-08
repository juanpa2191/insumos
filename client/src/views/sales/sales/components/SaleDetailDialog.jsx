// Detalle de una venta (solo lectura): cliente, dirección de entrega, líneas con su lote, totales e
// historial, con las acciones que admite su estado (`allowedActions` del servidor) cruzadas con los permisos.
// Despachada: su cuenta de cobro (emitir y descargar el PDF, SPEC_COBRO etapa 1).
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
import { deleteSaleAPI, dispatchSaleAPI, getSaleAPI } from 'api/requests/salesApi';
import useCanDo from 'hooks/useCanDo';
import useConfirm from 'hooks/useConfirm';
import { fDateOnly, fDateTime } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import { identityText } from 'utils/lotIdentity';
import { newIdempotencyKey } from 'utils/idempotency';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';
import CancelSaleDialog from './CancelSaleDialog';
import SaleChargeAccount from './SaleChargeAccount';
import SaleStateChip from './SaleStateChip';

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

const lotText = (line) => {
  if (!line.tracksStock) return 'Servicio';
  if (!line.lotId) return 'Sin lote';
  // Con la marca, el laboratorio y el registro del lote (DESGLOSE_LOTE_MARCA_REGISTRO).
  return [line.lotNumber ? `Lote ${line.lotNumber}` : 'Sin número de lote', line.expiryDate && `vence ${fDateOnly(line.expiryDate)}`, identityText(line)]
    .filter(Boolean)
    .join(' · ');
};

const SaleDetailDialog = forwardRef(function SaleDetailDialog({ onChanged, onEdit }, ref) {
  const canDo = useCanDo();
  const confirm = useConfirm();
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const [sale, setSale] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const dispatchKey = useRef(null);

  const load = async (salId) => {
    setSale(null);
    try {
      setSale((await getSaleAPI(salId)).data);
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudo cargar la venta.'));
      setOpen(false);
    }
  };

  useImperativeHandle(ref, () => ({
    show(row) {
      dispatchKey.current = newIdempotencyKey();
      setOpen(true);
      load(row.salId);
    }
  }));

  const allows = (action) => sale?.allowedActions.includes(action);
  const can = {
    edit: allows('edit') && canDo('sales.sales.create'),
    delete: allows('delete') && canDo('sales.sales.delete'),
    dispatch: allows('dispatch') && canDo('sales.sales.dispatch'),
    cancel: allows('cancel') && canDo('sales.sales.cancel')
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

  const onDispatch = async () => {
    const ok = await confirm({
      title: `¿Despachar ${sale.number}?`,
      message: 'La mercancía sale del inventario de los lotes elegidos. Después solo se puede anular.',
      confirmText: 'Despachar'
    });
    if (ok && (await run(() => dispatchSaleAPI(sale.salId, dispatchKey.current), 'No se pudo despachar la venta.'))) load(sale.salId);
  };

  const onDelete = async () => {
    const ok = await confirm({
      title: `¿Eliminar el borrador ${sale.number}?`,
      message: 'La acción queda registrada.',
      confirmText: 'Eliminar'
    });
    if (ok && (await run(() => deleteSaleAPI(sale.salId), 'No se pudo eliminar el borrador.'))) setOpen(false);
  };

  const address = sale?.address;

  return (
    <Dialog open={open} onClose={() => !busy && setOpen(false)} fullScreen={isMobile} fullWidth maxWidth="md">
      <DialogTitle sx={{ pr: 6 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <span>Venta {sale?.number}</span>
          {sale && <SaleStateChip state={sale.state} name={sale.stateName} />}
        </Stack>
        <IconButton aria-label="Cerrar" onClick={() => setOpen(false)} disabled={busy} sx={{ position: 'absolute', right: 12, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ p: { xs: 2, sm: 3 } }}>
        {sale ? (
          <Stack spacing={2}>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Info label="Cliente">
                  {sale.customerName}
                  <Typography variant="caption" color="text.secondary" component="div">
                    {sale.customerDocument}
                  </Typography>
                </Info>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Info label="Fecha">{fDateOnly(sale.saleDate)}</Info>
              </Grid>
              <Grid size={{ xs: 6, sm: 3 }}>
                <Info label="Despachada">{sale.dispatchedAt && fDateTime(sale.dispatchedAt)}</Info>
              </Grid>
              <Grid size={{ xs: 12 }}>
                <Info label="Dirección de entrega">
                  {address && (
                    <>
                      {[address.name, address.address, address.cityText].filter(Boolean).join(' · ')}
                      {(address.phone || address.deliveryNotes) && (
                        <Typography variant="caption" color="text.secondary" component="div">
                          {[address.phone, address.deliveryNotes].filter(Boolean).join(' · ')}
                        </Typography>
                      )}
                    </>
                  )}
                </Info>
              </Grid>
              {sale.notes && (
                <Grid size={{ xs: 12 }}>
                  <Info label="Observaciones">{sale.notes}</Info>
                </Grid>
              )}
            </Grid>

            <Divider />
            <Typography variant="subtitle1">Productos ({sale.lines.length})</Typography>
            <Stack spacing={1}>
              {sale.lines.map((line) => (
                <Card key={line.sllId} variant="outlined">
                  <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
                    <Typography variant="subtitle2" sx={{ overflowWrap: 'anywhere' }}>
                      {line.productCode} · {line.productName}
                    </Typography>
                    <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 2, rowGap: 0.5, mt: 0.5 }}>
                      <Typography variant="body2">
                        {line.quantity} × {fMoneyText(line.unitPrice)}
                      </Typography>
                      <Typography variant="body2" color={line.tracksStock && !line.lotId ? 'error.main' : 'text.secondary'}>
                        {lotText(line)}
                      </Typography>
                      <Typography variant="body2" sx={{ ml: 'auto', fontWeight: 600 }}>
                        {fMoneyText(line.total)}
                      </Typography>
                    </Stack>
                    {line.returnedQuantity > 0 && (
                      <Typography variant="caption" color="warning.main" component="p" sx={{ mt: 0.5 }}>
                        Devuelto en notas crédito: {line.returnedQuantity} de {line.quantity}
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
              <Typography variant="h4" component="p">
                Total {fMoneyText(sale.total)}
              </Typography>
            </Stack>

            <SaleChargeAccount
              sale={sale}
              disabled={busy}
              onIssued={() => {
                onChanged();
                load(sale.salId);
              }}
            />

            {sale.history.length > 0 && (
              <>
                <Divider />
                <Typography variant="subtitle1">Historial</Typography>
                <Stack spacing={1}>
                  {sale.history.map((h) => (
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
      {sale && (can.edit || can.delete || can.dispatch || can.cancel) && (
        <Stack direction={{ xs: 'column-reverse', sm: 'row' }} spacing={1} sx={{ justifyContent: 'flex-end', px: { xs: 2, sm: 3 }, py: 2 }}>
          {can.delete && (
            <Button color="error" onClick={onDelete} disabled={busy}>
              Eliminar borrador
            </Button>
          )}
          {can.cancel && (
            <Button color="error" variant="outlined" onClick={() => setCancelling(sale)} disabled={busy}>
              Anular
            </Button>
          )}
          {can.edit && (
            <Button
              variant="outlined"
              onClick={() => {
                setOpen(false);
                onEdit(sale);
              }}
              disabled={busy}
            >
              Editar
            </Button>
          )}
          {can.dispatch && (
            <Button variant="contained" onClick={onDispatch} disabled={busy}>
              {busy ? 'Despachando…' : 'Despachar'}
            </Button>
          )}
        </Stack>
      )}
      <CancelSaleDialog
        sale={cancelling}
        onClose={() => setCancelling(null)}
        onCancelled={() => {
          setCancelling(null);
          onChanged();
          load(sale.salId);
        }}
      />
    </Dialog>
  );
});

SaleDetailDialog.propTypes = { onChanged: PropTypes.func.isRequired, onEdit: PropTypes.func.isRequired };

export default SaleDetailDialog;
