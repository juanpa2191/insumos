// Revisión de la factura leída (SPEC_LECTURA_FACTURAS, "Revisión en pantalla"; DESGLOSE_LECTURA_FOTO,
// tarea 6). Arriba, el resumen ("12 renglones leídos · 9 reconocidos…"), la fecha impresa (solo
// referencia) y los avisos. Debajo, los renglones que piden una decisión: el sugerido (se acepta o se
// cambia el producto) y el que no tiene producto (se busca o se descarta). Cada uno muestra el texto de
// la factura y permite poner la equivalencia de unidades. Lo reconocido ya está en las líneas. Cada
// marca lleva texto e ícono, no solo color.
import PropTypes from 'prop-types';
import { useState } from 'react';
import { Alert, Box, Button, Chip, IconButton, Stack, TextField, Typography } from '@mui/material';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import ReportProblemOutlinedIcon from '@mui/icons-material/ReportProblemOutlined';
import BlockIcon from '@mui/icons-material/Block';
import CloseIcon from '@mui/icons-material/Close';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import { READ_MARKS } from '../purchaseOptions';
import ProductSearch from './ProductSearch';

const UNITS = /^[1-9]\d{0,5}$/;

const MARK_CHIPS = {
  [READ_MARKS.SUGGESTED]: { label: 'Sugerido', color: 'warning', icon: <HelpOutlineIcon /> },
  [READ_MARKS.NONE]: { label: 'Sin producto', color: 'error', icon: <ReportProblemOutlinedIcon /> },
  discarded: { label: 'Descartado', color: 'default', icon: <BlockIcon /> }
};

/** Lo que dice la factura del renglón: cantidad × valor, lote y vencimiento. */
export function InvoiceFacts({ row }) {
  const facts = [
    `${row.invoice?.quantity ?? '¿?'} × ${row.invoice?.unitCost ? fMoneyText(row.invoice.unitCost) : '¿?'}`,
    row.discountPercent && row.discountPercent !== '0.00' && `dcto. ${row.discountPercent} %`,
    row.lotNumber && `Lote ${row.lotNumber}`,
    row.expiryDate && `Vence ${fDateOnly(row.expiryDate)}`
  ].filter(Boolean);
  return (
    <Typography variant="caption" color="text.secondary" component="p">
      {facts.join(' · ')}
    </Typography>
  );
}

InvoiceFacts.propTypes = { row: PropTypes.object.isRequired };

const filterStock = (p) => p.tracksStock;

function PendingRow({ item, onAccept, onDiscard, onRestore }) {
  const { row, discarded } = item;
  const [product, setProduct] = useState(row.mark === READ_MARKS.SUGGESTED ? row.product : null);
  const [invoiceUnits, setInvoiceUnits] = useState(String(row.source?.invoiceUnits ?? 1));
  const [productUnits, setProductUnits] = useState(String(row.source?.productUnits ?? 1));
  const [busy, setBusy] = useState(false);
  const chip = MARK_CHIPS[discarded ? 'discarded' : row.mark];
  const unitsValid = UNITS.test(invoiceUnits) && UNITS.test(productUnits);

  const accept = async () => {
    setBusy(true);
    try {
      await onAccept(item.key, product, { invoiceUnits: Number(invoiceUnits), productUnits: Number(productUnits) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, opacity: discarded ? 0.7 : 1 }}>
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
          <Chip size="small" variant="outlined" color={chip.color} icon={chip.icon} label={chip.label} />
          <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere', flex: 1 }}>
            {row.description || row.text}
          </Typography>
        </Stack>
        {/* El código es del proveedor: solo para ubicar el renglón en el papel; el producto se busca por el nombre. */}
        {row.code && (
          <Typography variant="caption" color="text.secondary">
            Código en la factura: {row.code}
          </Typography>
        )}
        <InvoiceFacts row={row} />
        {row.warnings?.map((w) => (
          <Typography key={w} variant="caption" color="warning.dark" component="p">
            {w}
          </Typography>
        ))}
        {discarded ? (
          <Box>
            <Button size="small" onClick={() => onRestore(item.key)} sx={{ minHeight: 44 }}>
              Recuperar
            </Button>
          </Box>
        ) : (
          <>
            {product ? (
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Typography variant="body2" sx={{ flex: 1, overflowWrap: 'anywhere' }}>
                  {row.mark === READ_MARKS.SUGGESTED && product.value === row.product?.value ? 'Sugerido: ' : 'Producto: '}
                  <strong>{product.label}</strong>
                </Typography>
                <Button size="small" onClick={() => setProduct(null)} sx={{ minHeight: 44 }}>
                  Cambiar
                </Button>
              </Stack>
            ) : (
              <ProductSearch label="Buscar el producto" onSelect={setProduct} filter={filterStock} />
            )}
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <TextField
                size="small"
                label="De la factura"
                value={invoiceUnits}
                onChange={(e) => setInvoiceUnits(e.target.value.replace(/\D/g, ''))}
                error={!UNITS.test(invoiceUnits)}
                slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                sx={{ width: 110 }}
              />
              <Typography variant="body2">=</Typography>
              <TextField
                size="small"
                label="Del producto"
                value={productUnits}
                onChange={(e) => setProductUnits(e.target.value.replace(/\D/g, ''))}
                error={!UNITS.test(productUnits)}
                slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                sx={{ width: 110 }}
              />
            </Stack>
            <Typography variant="caption" color="text.secondary" component="p">
              Equivalencia de unidades. Ejemplo: 100 agujas de la factura = 1 caja del producto.
            </Typography>
            <Stack direction="row" spacing={1}>
              <Button variant="contained" size="small" disabled={!product || !unitsValid || busy} onClick={accept} sx={{ minHeight: 44, flex: 1 }}>
                {busy ? 'Agregando…' : 'Agregar a la compra'}
              </Button>
              <Button color="inherit" size="small" onClick={() => onDiscard(item.key)} sx={{ minHeight: 44 }}>
                Descartar
              </Button>
            </Stack>
          </>
        )}
      </Stack>
    </Box>
  );
}

PendingRow.propTypes = {
  item: PropTypes.shape({ key: PropTypes.string.isRequired, row: PropTypes.object.isRequired, discarded: PropTypes.bool }).isRequired,
  onAccept: PropTypes.func.isRequired,
  onDiscard: PropTypes.func.isRequired,
  onRestore: PropTypes.func.isRequired
};

export default function InvoiceReview({ review, onAccept, onDiscard, onRestore, onClose }) {
  const open = review.items.filter((i) => !i.discarded);
  const { summary } = review;
  return (
    <Stack spacing={1.5} sx={{ mb: 2 }} component="section" aria-label="Revisión de la factura">
      <Alert
        severity={open.length ? 'info' : 'success'}
        action={
          open.length === 0 && (
            <IconButton aria-label="Cerrar la revisión" size="small" onClick={onClose}>
              <CloseIcon fontSize="small" />
            </IconButton>
          )
        }
      >
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {summary.rows} renglones leídos · {summary.recognized} reconocidos · {summary.suggested} sugeridos · {summary.none} sin producto
        </Typography>
        {review.printedDate && (
          <Typography variant="caption" component="p">
            Fecha impresa en la factura: {fDateOnly(review.printedDate)}. Es solo una referencia: escribe la fecha de pago.
          </Typography>
        )}
        <Typography variant="caption" component="p">
          Revisa cada producto contra la factura antes de guardar.
        </Typography>
      </Alert>
      {review.warnings.length > 0 && (
        <Alert severity="warning">
          {review.warnings.map((w) => (
            <Typography key={w} variant="body2">
              {w}
            </Typography>
          ))}
        </Alert>
      )}
      {review.items.length > 0 && (
        <Stack spacing={1}>
          <Typography variant="subtitle1" component="h3">
            Renglones por revisar ({open.length})
          </Typography>
          {review.items.map((item) => (
            <PendingRow key={item.key} item={item} onAccept={onAccept} onDiscard={onDiscard} onRestore={onRestore} />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

InvoiceReview.propTypes = {
  review: PropTypes.shape({
    printedDate: PropTypes.string,
    warnings: PropTypes.arrayOf(PropTypes.string).isRequired,
    summary: PropTypes.shape({ rows: PropTypes.number, recognized: PropTypes.number, suggested: PropTypes.number, none: PropTypes.number }).isRequired,
    items: PropTypes.array.isRequired
  }).isRequired,
  onAccept: PropTypes.func.isRequired,
  onDiscard: PropTypes.func.isRequired,
  onRestore: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired
};
