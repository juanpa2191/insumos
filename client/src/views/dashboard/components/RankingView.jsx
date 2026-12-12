// Ranking del tablero (SPEC_TABLERO, alcances 3, 4, 8, 9 y 11): barras horizontales y su lista, con lo
// que queda en "otros". Por defecto, productos, clientes o grupos de las ventas; con `fetcher`, otro
// ranking de la misma forma (devoluciones, compras). Tocar uno llama a onSelect({ type, id, label });
// un renglón sin id ("Sin marca") no baja. Con `compact` (vista principal del inicio, DESGLOSE_TABLERO_TABS)
// se ve solo la gráfica, con su descripción accesible, y la lista abre en la ventana con "Ver lista".
import PropTypes from 'prop-types';
import { useCallback, useMemo, useState } from 'react';
import { Button, Skeleton, Stack, Typography } from '@mui/material';
import ListAltIcon from '@mui/icons-material/ListAlt';
import { getSalesRankingAPI } from 'api/requests/dashboardApi';
import { fMoneyText } from 'utils/formatMoney';
import { fMetric, METRICS } from '../dashboardOptions';
import useDashboardData from '../useDashboardData';
import BarChart from './BarChart';
import ListDialog from './ListDialog';
import RankingList from './RankingList';

export default function RankingView({
  dimension,
  fetcher = getSalesRankingAPI,
  period,
  metric,
  filters,
  limit = 10,
  onSelect,
  secondary,
  title,
  emptyMessage,
  compact = false
}) {
  const [listOpen, setListOpen] = useState(false);
  const params = useMemo(() => ({ ...period, ...filters, dimension, metric, limit }), [period, filters, dimension, metric, limit]);
  const { data, loading } = useDashboardData(fetcher, params);
  const items = useMemo(() => data?.items ?? [], [data]);
  const select = useCallback(
    (index) => {
      const item = items[index];
      if (onSelect && item && item.id !== null) onSelect({ type: dimension, id: String(item.id), label: item.name });
    },
    [items, dimension, onSelect]
  );

  if (loading && !data) return <Skeleton variant="rounded" height={260} />;
  if (!items.length) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
        {emptyMessage}
      </Typography>
    );
  }
  const others = data.others;
  const hasOthers = others.units > 0 || others.value !== '0.00';
  const rows = items.map((item, index) => ({
    ...item,
    key: item.id ?? `none-${index}`,
    title: item.name,
    subtitle: item.code ?? undefined,
    selectable: item.id !== null,
    ...(secondary ? { secondary: secondary(item) } : {})
  }));

  const othersText = hasOthers ? `Otros: ${fMetric(others, metric)} · ` : '';
  const totalText = `${othersText}Total: ${metric === METRICS.UNITS ? fMetric(data.total, metric) : fMoneyText(data.total.value)}`;
  const list = (onPick) => (
    <RankingList
      rows={rows}
      metric={metric}
      onSelect={onSelect ? (_row, index) => onPick(index) : undefined}
      footer={
        <Typography variant="caption" color="text.secondary">
          {totalText}
        </Typography>
      }
    />
  );
  // La descripción accesible nombra el primero y el total: la lista completa está a un toque.
  const summary = `${items[0].name}, ${fMetric(items[0], metric)}. ${totalText}`;

  return (
    <Stack spacing={1} sx={{ opacity: loading ? 0.6 : 1 }}>
      <BarChart
        horizontal
        items={items}
        labels={items.map((item) => item.name)}
        metric={metric}
        onSelect={onSelect ? select : undefined}
        height={Math.max(160, items.length * 34 + 40)}
        ariaLabel={
          compact
            ? `Gráfico de barras: ${title}. Primero: ${summary} Usa "Ver lista" para leer todas las cifras.`
            : `Gráfico de barras: ${title}. La lista de abajo tiene las mismas cifras.`
        }
      />
      {compact ? (
        <>
          <Button
            size="small"
            startIcon={<ListAltIcon />}
            onClick={() => setListOpen(true)}
            sx={{ alignSelf: 'flex-start', minHeight: 44 }}
          >
            Ver lista
          </Button>
          <ListDialog open={listOpen} title={title.charAt(0).toUpperCase() + title.slice(1)} onClose={() => setListOpen(false)}>
            {list((index) => {
              setListOpen(false);
              select(index);
            })}
          </ListDialog>
        </>
      ) : (
        list(select)
      )}
    </Stack>
  );
}

RankingView.propTypes = {
  dimension: PropTypes.string.isRequired,
  fetcher: PropTypes.func,
  period: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired,
  filters: PropTypes.object,
  limit: PropTypes.number,
  onSelect: PropTypes.func,
  secondary: PropTypes.func,
  title: PropTypes.string.isRequired,
  emptyMessage: PropTypes.string.isRequired,
  compact: PropTypes.bool
};
