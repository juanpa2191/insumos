// Kardex de un lote: cada entrada y salida con el saldo después de ella, del más reciente al más viejo.
import { forwardRef, useImperativeHandle, useState } from 'react';
import { Box, CircularProgress, Dialog, DialogContent, DialogTitle, Divider, IconButton, Stack, Typography, useMediaQuery } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { getLotMovementsAPI } from 'api/requests/stockApi';
import { fDateOnly, fDateTime } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import { apiErrorMessage, showError } from 'services/ToastService';

const KardexDialog = forwardRef(function KardexDialog(_props, ref) {
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const [open, setOpen] = useState(false);
  const [kardex, setKardex] = useState(null);

  useImperativeHandle(ref, () => ({
    async show(row) {
      setKardex(null);
      setOpen(true);
      try {
        setKardex((await getLotMovementsAPI(row.lotId)).data);
      } catch (err) {
        showError(apiErrorMessage(err, 'No se pudieron cargar los movimientos.'));
        setOpen(false);
      }
    }
  }));

  return (
    <Dialog open={open} onClose={() => setOpen(false)} fullScreen={isMobile} fullWidth maxWidth="sm">
      <DialogTitle sx={{ pr: 6 }}>
        Movimientos
        <IconButton aria-label="Cerrar" onClick={() => setOpen(false)} sx={{ position: 'absolute', right: 12, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {kardex ? (
          <Stack spacing={2}>
            <Box>
              <Typography variant="subtitle1" sx={{ overflowWrap: 'anywhere' }}>
                {kardex.productCode} · {kardex.productName}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {kardex.lotNumber ? `Lote ${kardex.lotNumber}` : 'Sin lote'}
                {kardex.expiryDate && ` · vence ${fDateOnly(kardex.expiryDate)}`} · existencia {kardex.quantity}
              </Typography>
            </Box>
            <Divider />
            {kardex.movements.map((m) => (
              <Stack key={m.movId} direction="row" spacing={2} sx={{ alignItems: 'flex-start' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2">{m.typeName}</Typography>
                  <Typography variant="caption" color="text.secondary" component="div" sx={{ overflowWrap: 'anywhere' }}>
                    {[m.document, m.supplierName, m.customerName].filter(Boolean).join(' · ')}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" component="div">
                    {m.createdByName} · {fDateTime(m.createdAt)}
                    {m.unitCost && ` · ${fMoneyText(m.unitCost)} c/u`}
                  </Typography>
                </Box>
                <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                  <Typography variant="subtitle2" color={m.quantity > 0 ? 'success.main' : 'error.main'}>
                    {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Saldo {m.balance}
                  </Typography>
                </Box>
              </Stack>
            ))}
          </Stack>
        ) : (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
            <CircularProgress aria-label="Cargando" />
          </Box>
        )}
      </DialogContent>
    </Dialog>
  );
});

export default KardexDialog;
