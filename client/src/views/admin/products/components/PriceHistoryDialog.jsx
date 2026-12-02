// Historial de precios de un producto (docs/specs/SPEC_HISTORIAL_PRECIOS.md): el costo de cada compra
// confirmada con su variación frente a la anterior, y los cambios del precio de venta con su origen.
// Solo lectura; pantalla completa en el teléfono. `show(prdId)` lo abre.
import { forwardRef, useImperativeHandle, useState } from 'react';
import {
  Box,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Stack,
  Tab,
  Tabs,
  Typography,
  useMediaQuery
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { getPriceHistoryAPI } from 'api/requests/productsApi';
import { apiErrorMessage, showError } from 'services/ToastService';
import { fDateOnly, fDateTime } from 'utils/formatDate';
import { fMoneyText, fPercentText } from 'utils/formatMoney';
import PriceVariation from './PriceVariation';

function Summary({ label, value, caption }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="subtitle1">{value}</Typography>
      {caption}
    </Box>
  );
}

function Empty({ text }) {
  return (
    <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
      {text}
    </Typography>
  );
}

const PriceHistoryDialog = forwardRef(function PriceHistoryDialog(_props, ref) {
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState(null);
  const [tab, setTab] = useState('purchases');

  useImperativeHandle(ref, () => ({
    async show(prdId) {
      setHistory(null);
      setTab('purchases');
      setOpen(true);
      try {
        setHistory((await getPriceHistoryAPI(prdId)).data);
      } catch (err) {
        showError(apiErrorMessage(err, 'No se pudo cargar el historial de precios.'));
        setOpen(false);
      }
    }
  }));

  const product = history?.product;

  return (
    <Dialog open={open} onClose={() => setOpen(false)} fullScreen={isMobile} fullWidth maxWidth="sm">
      <DialogTitle sx={{ pr: 6 }}>
        Historial de precios
        <IconButton aria-label="Cerrar" onClick={() => setOpen(false)} sx={{ position: 'absolute', right: 12, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {history ? (
          <Stack spacing={2}>
            <Typography variant="subtitle1" sx={{ overflowWrap: 'anywhere' }}>
              {product.code} · {product.name}
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 2 }}>
              <Summary
                label="Precio de venta"
                value={fMoneyText(product.salePrice)}
                caption={
                  product.profitPercent && (
                    <Typography variant="caption" color="text.secondary">
                      Ganancia de referencia {fPercentText(product.profitPercent)}
                    </Typography>
                  )
                }
              />
              <Summary
                label="Último costo"
                value={fMoneyText(product.lastCost)}
                caption={
                  product.marginPercent && (
                    <Typography variant="caption" color={product.marginPercent.startsWith('-') ? 'error.main' : 'text.secondary'}>
                      {product.marginPercent.startsWith('-')
                        ? `El precio está ${fPercentText(product.marginPercent.slice(1))} por debajo`
                        : `El precio gana ${fPercentText(product.marginPercent)}`}
                    </Typography>
                  )
                }
              />
            </Box>
            <Tabs value={tab} onChange={(_e, value) => setTab(value)} variant="fullWidth">
              <Tab value="purchases" label={`Costo de compra (${history.purchases.length})`} />
              <Tab value="salePrices" label={`Precio de venta (${history.salePrices.length})`} />
            </Tabs>

            {tab === 'purchases' &&
              (history.purchases.length === 0 ? (
                <Empty text="Todavía no hay compras confirmadas de este producto." />
              ) : (
                <Stack divider={<Divider />} spacing={1.5}>
                  {history.purchases.map((p) => (
                    <Stack key={p.purId} direction="row" spacing={2} sx={{ alignItems: 'flex-start' }}>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="body2">
                          {fDateOnly(p.invoiceDate)} · {p.number}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" component="div" sx={{ overflowWrap: 'anywhere' }}>
                          {[p.supplierName, p.invoiceNumber && `Factura ${p.invoiceNumber}`, `${p.quantity} und.`].filter(Boolean).join(' · ')}
                        </Typography>
                      </Box>
                      <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                        <Typography variant="subtitle2">{fMoneyText(p.unitCost)}</Typography>
                        <PriceVariation value={p.variationPercent} variant="caption" />
                      </Box>
                    </Stack>
                  ))}
                </Stack>
              ))}

            {tab === 'salePrices' &&
              (history.salePrices.length === 0 ? (
                <Empty text="El precio de venta no ha cambiado." />
              ) : (
                <Stack divider={<Divider />} spacing={1.5}>
                  {history.salePrices.map((c) => (
                    <Stack key={`${c.date}-${c.source}-${c.newPrice}`} direction="row" spacing={2} sx={{ alignItems: 'flex-start' }}>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="body2">{c.source}</Typography>
                        <Typography variant="caption" color="text.secondary" component="div">
                          {[c.userName, fDateTime(c.date)].filter(Boolean).join(' · ')}
                        </Typography>
                        {(c.oldPercent || c.newPercent) && (
                          <Typography variant="caption" color="text.secondary" component="div">
                            Ganancia {fPercentText(c.oldPercent)} → {fPercentText(c.newPercent)}
                          </Typography>
                        )}
                      </Box>
                      <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                        <Typography variant="subtitle2">{c.newPrice ? fMoneyText(c.newPrice) : 'Sin cambio'}</Typography>
                        {c.oldPrice && (
                          <Typography variant="caption" color="text.secondary" component="div">
                            antes {fMoneyText(c.oldPrice)}
                          </Typography>
                        )}
                        {c.oldPrice && <PriceVariation value={c.variationPercent} neutral variant="caption" />}
                      </Box>
                    </Stack>
                  ))}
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

export default PriceHistoryDialog;
