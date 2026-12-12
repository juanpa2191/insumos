// Ventas por mes (SPEC_TABLERO, alcance 2 y 5): barras por mes y su vista en texto con el producto
// más vendido de cada mes. Tocar un mes lo abre; tocar el producto del mes abre ese producto en ese mes.
// Con `compact` (vista principal del inicio, DESGLOSE_TABLERO_TABS), solo la gráfica: la tabla abre en
// la ventana con "Ver tabla".
import PropTypes from 'prop-types';
import { useCallback, useMemo, useState } from 'react';
import { Button, Link, Skeleton, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography, useMediaQuery } from '@mui/material';
import { getSalesMonthlyAPI } from 'api/requests/dashboardApi';
import { fMoneyText, fPercentText } from 'utils/formatMoney';
import { barLength as barLengthOf, fMetric, fMonth, METRICS } from '../dashboardOptions';
import useDashboardData from '../useDashboardData';
import ListAltIcon from '@mui/icons-material/ListAlt';
import BarChart from './BarChart';
import ListDialog from './ListDialog';
import RankingList from './RankingList';

export default function MonthlyView({ period, metric, filters = {}, onSelect, showTopProduct = true, emptyMessage, compact = false }) {
  const [tableOpen, setTableOpen] = useState(false);
  const params = useMemo(() => ({ ...period, ...filters, metric }), [period, filters, metric]);
  const { data, loading } = useDashboardData(getSalesMonthlyAPI, params);
  const months = useMemo(() => data?.months ?? [], [data]);
  const isDesktop = useMediaQuery((theme) => theme.breakpoints.up('md'));
  const selectMonth = useCallback(
    (index) => onSelect && months[index] && onSelect([{ type: 'month', id: months[index].month }]),
    [months, onSelect]
  );
  const selectTop = (row) =>
    onSelect([
      { type: 'month', id: row.month },
      { type: 'product', id: String(row.topProduct.prdId), label: row.topProduct.name }
    ]);

  if (loading && !data) return <Skeleton variant="rounded" height={300} />;
  const hasSales = months.some((m) => m.salesCount > 0);
  if (!hasSales) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
        {emptyMessage}
      </Typography>
    );
  }
  const withMargin = data.canSeeCost;
  const best = months.reduce((top, m) => (barLengthOf(m, metric) > barLengthOf(top, metric) ? m : top), months[0]);
  // En la ventana, tocar un mes la cierra y abre el detalle.
  const pick =
    (fn) =>
    (...args) => {
      setTableOpen(false);
      fn(...args);
    };
  const selectMonthIn = compact ? pick(selectMonth) : selectMonth;
  const selectTopIn = compact ? pick(selectTop) : selectTop;

  const table = isDesktop ? (
    <Table size="small" aria-label="Ventas por mes">
      <TableHead>
        <TableRow>
          <TableCell>Mes</TableCell>
          <TableCell align="right">Valor</TableCell>
          <TableCell align="right">Unidades</TableCell>
          <TableCell align="right">Ventas</TableCell>
          {withMargin && <TableCell align="right">Margen</TableCell>}
          {showTopProduct && <TableCell>Producto más vendido</TableCell>}
        </TableRow>
      </TableHead>
      <TableBody>
        {months.map((row, index) => (
          <TableRow key={row.month} hover>
            <TableCell>
              {onSelect ? (
                <Link
                  component="button"
                  variant="body2"
                  onClick={() => selectMonthIn(index)}
                  sx={{ minHeight: 32, textTransform: 'capitalize' }}
                >
                  {fMonth(row.month, true)}
                </Link>
              ) : (
                fMonth(row.month, true)
              )}
            </TableCell>
            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
              {fMoneyText(row.value)}
            </TableCell>
            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
              {row.units.toLocaleString('es-CO')}
            </TableCell>
            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
              {row.salesCount}
            </TableCell>
            {withMargin && (
              <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                {row.margin ? `${fMoneyText(row.margin)} (${fPercentText(row.marginPercent)})` : '—'}
              </TableCell>
            )}
            {showTopProduct && (
              <TableCell>
                {row.topProduct ? (
                  <Link component="button" variant="body2" onClick={() => selectTopIn(row)} disabled={!onSelect} sx={{ textAlign: 'left' }}>
                    {row.topProduct.name} · {fMetric(row.topProduct, metric)}
                  </Link>
                ) : (
                  '—'
                )}
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ) : (
    <RankingList
      numbered={false}
      metric={metric}
      onSelect={onSelect ? (_row, index) => selectMonthIn(index) : undefined}
      rows={months.map((row) => ({
        ...row,
        key: row.month,
        title: fMonth(row.month, true),
        subtitle: showTopProduct && row.topProduct ? `Más vendido: ${row.topProduct.name}` : undefined
      }))}
    />
  );

  return (
    <Stack spacing={2} sx={{ opacity: loading ? 0.6 : 1 }}>
      <BarChart
        items={months}
        labels={months.map((m) => fMonth(m.month))}
        metric={metric}
        onSelect={onSelect ? selectMonth : undefined}
        ariaLabel={
          compact
            ? `Gráfico de barras: ventas por mes. El mes más alto fue ${fMonth(best.month, true)} con ${fMetric(best, metric)}. Usa "Ver tabla" para leer todas las cifras.`
            : 'Gráfico de barras: ventas por mes. La tabla de abajo tiene las mismas cifras.'
        }
      />
      {compact ? (
        <>
          <Button
            size="small"
            startIcon={<ListAltIcon />}
            onClick={() => setTableOpen(true)}
            sx={{ alignSelf: 'flex-start', minHeight: 44 }}
          >
            Ver tabla
          </Button>
          <ListDialog open={tableOpen} title="Ventas por mes" onClose={() => setTableOpen(false)}>
            {table}
          </ListDialog>
        </>
      ) : (
        table
      )}
    </Stack>
  );
}

MonthlyView.propTypes = {
  period: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired,
  filters: PropTypes.object,
  onSelect: PropTypes.func,
  showTopProduct: PropTypes.bool,
  emptyMessage: PropTypes.string.isRequired,
  compact: PropTypes.bool
};
