// Barras del tablero (DESIGN_SYSTEM, "Gráficos"): una serie en un solo color de la paleta activa,
// tooltip con el modo del tema y la cifra exacta del servidor. Tocar una barra llama a onSelect con su
// índice (drill-down). La vista en texto la pone quien lo usa, al lado.
import PropTypes from 'prop-types';
import { lazy, Suspense, useMemo } from 'react';
import { Box, Skeleton } from '@mui/material';
import useSchemePalette from 'hooks/useSchemePalette';
import { barLength, fAxisMoney, fMetric, METRICS } from '../dashboardOptions';

// apexcharts pesa: va en su propio archivo y se carga después de las cifras.
const Chart = lazy(() => import('react-apexcharts'));

export default function BarChart({ items, labels, metric, onSelect, horizontal = false, height = 300, ariaLabel }) {
  const palette = useSchemePalette();

  const options = useMemo(
    () => ({
      chart: {
        type: 'bar',
        fontFamily: 'inherit',
        toolbar: { show: false },
        zoom: { enabled: false },
        animations: { enabled: false },
        background: 'transparent',
        events: {
          dataPointSelection: (_event, _ctx, { dataPointIndex }) => onSelect?.(dataPointIndex),
          xAxisLabelClick: (_event, _ctx, { labelIndex }) => labelIndex >= 0 && onSelect?.(labelIndex)
        }
      },
      theme: { mode: palette.mode },
      colors: [palette.primary.main],
      plotOptions: { bar: { horizontal, borderRadius: 3, columnWidth: '60%', barHeight: '70%' } },
      dataLabels: { enabled: false },
      states: { hover: { filter: { type: 'darken', value: 0.85 } }, active: { filter: { type: 'none' } } },
      grid: { borderColor: palette.divider, strokeDashArray: 3 },
      xaxis: {
        categories: labels,
        labels: {
          style: { colors: palette.text.secondary },
          trim: true,
          ...(horizontal ? { formatter: (v) => (metric === METRICS.UNITS ? v : fAxisMoney(v)) } : {})
        },
        axisBorder: { color: palette.divider },
        axisTicks: { color: palette.divider }
      },
      yaxis: {
        labels: {
          style: { colors: palette.text.secondary },
          maxWidth: horizontal ? 140 : 80,
          ...(horizontal ? {} : { formatter: (v) => (metric === METRICS.UNITS ? Math.round(v) : fAxisMoney(v)) })
        }
      },
      tooltip: {
        theme: palette.mode,
        y: { formatter: (_v, { dataPointIndex }) => fMetric(items[dataPointIndex], metric), title: { formatter: () => '' } }
      }
    }),
    [palette, labels, horizontal, metric, items, onSelect]
  );

  const series = useMemo(() => [{ name: metric === METRICS.UNITS ? 'Unidades' : 'Valor', data: items.map((item) => barLength(item, metric)) }], [items, metric]);

  return (
    <Box role="img" aria-label={ariaLabel} sx={{ cursor: onSelect ? 'pointer' : 'default', '& .apexcharts-tooltip': { boxShadow: 2 } }}>
      <Suspense fallback={<Skeleton variant="rounded" height={height} />}>
        <Chart type="bar" options={options} series={series} height={height} width="100%" />
      </Suspense>
    </Box>
  );
}

BarChart.propTypes = {
  items: PropTypes.arrayOf(PropTypes.shape({ value: PropTypes.string, units: PropTypes.number })).isRequired,
  labels: PropTypes.arrayOf(PropTypes.string).isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired,
  onSelect: PropTypes.func,
  horizontal: PropTypes.bool,
  height: PropTypes.number,
  ariaLabel: PropTypes.string.isRequired
};
