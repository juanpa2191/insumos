// Productos de una compra, desplegados bajo su fila del listado (DataTable, `renderExpanded`). Se
// cargan al desplegar con el mismo detalle del diálogo (get_purchase): el listado no los trae. En el
// teléfono, una lista compacta; desde md, una tabla pequeña.
import PropTypes from 'prop-types';
import { useEffect, useState } from 'react';
import { Box, CircularProgress, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography, useMediaQuery } from '@mui/material';
import { getPurchaseAPI } from 'api/requests/purchasesApi';
import { apiErrorMessage } from 'services/ToastService';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText, fPercentText } from 'utils/formatMoney';
import { identityText } from 'utils/lotIdentity';

const lotText = (line) =>
  [line.lotNumber && `Lote ${line.lotNumber}`, line.expiryDate && `vence ${fDateOnly(line.expiryDate)}`].filter(Boolean).join(' · ');

export default function PurchaseLinesPreview({ purId }) {
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('md'));
  const [lines, setLines] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let current = true;
    getPurchaseAPI(purId)
      .then(({ data }) => current && setLines(data.lines))
      .catch((err) => current && setError(apiErrorMessage(err, 'No se pudieron cargar los productos.')));
    return () => {
      current = false;
    };
  }, [purId]);

  if (error) {
    return (
      <Typography role="alert" color="error" variant="body2" sx={{ py: 1 }}>
        {error}
      </Typography>
    );
  }
  if (!lines) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
        <CircularProgress size={24} aria-label="Cargando productos" />
      </Box>
    );
  }

  if (isMobile) {
    return (
      <Stack divider={<Box sx={{ borderTop: 1, borderColor: 'divider' }} />} spacing={1}>
        {lines.map((line) => (
          <Box key={line.pulId}>
            <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
              {line.productCode} · {line.productName}
            </Typography>
            <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 1 }}>
              <Typography variant="caption" color="text.secondary">
                {line.quantity} × {fMoneyText(line.unitCost)}
                {line.discountPercent !== '0.00' && ` − ${fPercentText(line.discountPercent)}`}
                {line.vatRate !== '0.00' && ` + IVA ${fPercentText(line.vatRate)}`}
              </Typography>
              <Typography variant="body2">{fMoneyText(line.total)}</Typography>
            </Stack>
            {lotText(line) && (
              <Typography variant="caption" color="text.secondary" component="p">
                {lotText(line)}
              </Typography>
            )}
            {identityText(line) && (
              <Typography variant="caption" color="text.secondary" component="p" sx={{ overflowWrap: 'anywhere' }}>
                {identityText(line)}
              </Typography>
            )}
          </Box>
        ))}
      </Stack>
    );
  }

  return (
    // Números, lote y fechas en un solo renglón; solo el nombre del producto se parte.
    <Table
      size="small"
      aria-label="Productos de la compra"
      sx={{ '& td:not(:first-of-type), & th:not(:first-of-type)': { whiteSpace: 'nowrap' } }}
    >
      <TableHead>
        <TableRow>
          <TableCell>Producto</TableCell>
          <TableCell align="right">Cantidad</TableCell>
          <TableCell align="right">Costo sin IVA</TableCell>
          <TableCell align="right">Dcto.</TableCell>
          <TableCell align="right">IVA</TableCell>
          <TableCell>Lote</TableCell>
          <TableCell>Vencimiento</TableCell>
          <TableCell align="right">Total</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {lines.map((line) => (
          <TableRow key={line.pulId}>
            <TableCell>
              {line.productCode} · {line.productName}
              {identityText(line) && (
                <Typography variant="caption" color="text.secondary" component="p">
                  {identityText(line)}
                </Typography>
              )}
            </TableCell>
            <TableCell align="right">{line.quantity}</TableCell>
            <TableCell align="right">{fMoneyText(line.unitCost)}</TableCell>
            <TableCell align="right">{line.discountPercent === '0.00' ? '—' : fPercentText(line.discountPercent)}</TableCell>
            <TableCell align="right">{fPercentText(line.vatRate)}</TableCell>
            <TableCell>{line.lotNumber || '—'}</TableCell>
            <TableCell>{line.expiryDate ? fDateOnly(line.expiryDate) : '—'}</TableCell>
            <TableCell align="right">{fMoneyText(line.total)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

PurchaseLinesPreview.propTypes = { purId: PropTypes.number.isRequired };
