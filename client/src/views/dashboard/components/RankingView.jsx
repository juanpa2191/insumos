// Ranking del tablero (SPEC_TABLERO, alcances 3, 4, 8, 9 y 11): barras horizontales y su lista, con lo
// que queda en "otros". Por defecto, productos, clientes o grupos de las ventas; con `fetcher`, otro
// ranking de la misma forma (devoluciones, compras). Tocar uno llama a onSelect({ type, id, label });
// un renglón sin id ("Sin marca") no baja.
import PropTypes from 'prop-types';
import { useCallback, useMemo } from 'react';
import { Skeleton, Stack, Typography } from '@mui/material';
import { getSalesRankingAPI } from 'api/requests/dashboardApi';
import { fMoneyText } from 'utils/formatMoney';
import { fMetric, METRICS } from '../dashboardOptions';
import useDashboardData from '../useDashboardData';
import BarChart from './BarChart';
import RankingList from './RankingList';

export default function RankingView({ dimension, fetcher = getSalesRankingAPI, period, metric, filters, limit = 10, onSelect, secondary, title, emptyMessage }) {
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

  return (
    <Stack spacing={1} sx={{ opacity: loading ? 0.6 : 1 }}>
      <BarChart
        horizontal
        items={items}
        labels={items.map((item) => item.name)}
        metric={metric}
        onSelect={onSelect ? select : undefined}
        height={Math.max(160, items.length * 34 + 40)}
        ariaLabel={`Gráfico de barras: ${title}. La lista de abajo tiene las mismas cifras.`}
      />
      <RankingList
        rows={rows}
        metric={metric}
        onSelect={onSelect ? (_row, index) => select(index) : undefined}
        footer={
          <Typography variant="caption" color="text.secondary">
            {hasOthers ? `Otros: ${fMetric(others, metric)} · ` : ''}
            Total: {metric === METRICS.UNITS ? fMetric(data.total, metric) : fMoneyText(data.total.value)}
          </Typography>
        }
      />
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
  emptyMessage: PropTypes.string.isRequired
};
