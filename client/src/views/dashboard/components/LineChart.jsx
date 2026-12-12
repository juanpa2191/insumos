// Línea por día del tablero (DESGLOSE_TABLERO_TABS, tarea 5; DESIGN_SYSTEM, "Gráficos"): una serie en
// un solo color de la paleta activa, tooltip con el modo del tema y la cifra exacta del servidor.
// Tocar un punto llama a onSelect con su índice (drill-down del día).
import PropTypes from 'prop-types';
import { lazy, Suspense, useMemo } from 'react';
import { Box, Skeleton } from '@mui/material';
import useSchemePalette from 'hooks/useSchemePalette';
import { fDateOnly } from 'utils/formatDate';

// apexcharts pesa: va en su propio archivo y se carga después de las cifras.
const Chart = lazy(() => import('react-apexcharts'));

export default function LineChart({ dates, values, name, formatValue, formatAxis, onSelect, height = 260, ariaLabel }) {
  const palette = useSchemePalette();
  const options = useMemo(
    () => ({
      chart: {
        type: 'area',
        fontFamily: 'inherit',
        toolbar: { show: false },
        zoom: { enabled: false },
        animations: { enabled: false },
        background: 'transparent',
        events: {
          markerClick: (_event, _ctx, { dataPointIndex }) => onSelect?.(dataPointIndex),
          dataPointSelection: (_event, _ctx, { dataPointIndex }) => onSelect?.(dataPointIndex)
        }
      },
      theme: { mode: palette.mode },
      colors: [palette.primary.main],
      stroke: { curve: 'smooth', width: 2 },
      fill: { type: 'gradient', gradient: { shadeIntensity: 1, opacityFrom: 0.35, opacityTo: 0.02 } },
      dataLabels: { enabled: false },
      markers: { size: dates.length > 62 ? 0 : 3, hover: { size: 6 } },
      grid: { borderColor: palette.divider, strokeDashArray: 3 },
      xaxis: {
        type: 'datetime',
        categories: dates,
        labels: { style: { colors: palette.text.secondary }, datetimeUTC: false },
        axisBorder: { color: palette.divider },
        axisTicks: { color: palette.divider },
        tooltip: { enabled: false }
      },
      yaxis: { labels: { style: { colors: palette.text.secondary }, formatter: formatAxis } },
      tooltip: {
        theme: palette.mode,
        shared: false,
        intersect: false,
        x: { formatter: (_v, { dataPointIndex }) => fDateOnly(dates[dataPointIndex]) },
        y: { formatter: (_v, { dataPointIndex }) => formatValue(dataPointIndex), title: { formatter: () => '' } }
      }
    }),
    [palette, dates, formatValue, formatAxis, onSelect]
  );
  const series = useMemo(() => [{ name, data: values }], [name, values]);

  return (
    <Box role="img" aria-label={ariaLabel} sx={{ cursor: onSelect ? 'pointer' : 'default', '& .apexcharts-tooltip': { boxShadow: 2 } }}>
      <Suspense fallback={<Skeleton variant="rounded" height={height} />}>
        <Chart type="area" options={options} series={series} height={height} width="100%" />
      </Suspense>
    </Box>
  );
}

LineChart.propTypes = {
  dates: PropTypes.arrayOf(PropTypes.string).isRequired,
  values: PropTypes.arrayOf(PropTypes.number).isRequired,
  name: PropTypes.string.isRequired,
  formatValue: PropTypes.func.isRequired,
  formatAxis: PropTypes.func,
  onSelect: PropTypes.func,
  height: PropTypes.number,
  ariaLabel: PropTypes.string.isRequired
};
