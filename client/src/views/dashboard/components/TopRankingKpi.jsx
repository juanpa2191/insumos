// Tarjeta "el primero" del tablero (DESGLOSE_TABLERO_TABS): el producto, cliente o proveedor que más
// vende o compra en el periodo. Tocarla abre los 10 primeros en la ventana; en ventas, cada uno con su
// cifra del periodo anterior y una flecha (subió, bajó, igual o nuevo). Tocar un renglón cierra la
// ventana y abre su detalle.
import PropTypes from 'prop-types';
import { useMemo, useState } from 'react';
import { Avatar, Box, List, ListItemButton, Typography } from '@mui/material';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import FiberNewOutlinedIcon from '@mui/icons-material/FiberNewOutlined';
import RemoveIcon from '@mui/icons-material/Remove';
import { getSalesRankingAPI } from 'api/requests/dashboardApi';
import { fPercentText } from 'utils/formatMoney';
import { fMetric, METRICS } from '../dashboardOptions';
import useDashboardData from '../useDashboardData';
import Kpi from './Kpi';
import ListDialog from './ListDialog';

const TRENDS = {
  up: { icon: ArrowUpwardIcon, color: 'success.main', label: 'Subió frente al periodo anterior' },
  down: { icon: ArrowDownwardIcon, color: 'error.main', label: 'Bajó frente al periodo anterior' },
  same: { icon: RemoveIcon, color: 'text.secondary', label: 'Igual que el periodo anterior' },
  new: { icon: FiberNewOutlinedIcon, color: 'info.main', label: 'Sin ventas en el periodo anterior' }
};

/** Colores de las iniciales: se reparten por posición para distinguir renglones vecinos. */
const AVATAR_COLORS = ['primary', 'secondary', 'success', 'warning', 'info', 'error'];

/** Dos iniciales del nombre: "GUANTE DE NITRILO" → "GN". */
const initialsOf = (name) =>
  name
    .split(/\s+/)
    .filter((word) => word.length > 2 || /\d/.test(word))
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase() || name.slice(0, 2).toUpperCase();

const variationText = (percent) => {
  if (percent === null || percent === undefined) return { text: 'Sin ventas en el periodo anterior', tone: undefined };
  if (percent.startsWith('-')) return { text: `${fPercentText(percent.slice(1))} menos que el periodo anterior`, tone: 'error.main' };
  return { text: `${fPercentText(percent)} más que el periodo anterior`, tone: /[1-9]/.test(percent) ? 'success.main' : undefined };
};

function TrendList({ data, metric, onPick }) {
  const compare = data.variationPercent !== undefined;
  const variation = compare ? variationText(data.variationPercent) : null;
  return (
    <>
      <Typography variant="h3" component="p" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        {fMetric(data.total, metric)}
      </Typography>
      <Typography variant="body2" color={variation?.tone ?? 'text.secondary'} sx={{ mb: 1.5 }}>
        Total del periodo{variation ? ` · ${variation.text} (${fMetric(data.previous, metric)})` : ''}
      </Typography>
      <List dense disablePadding>
        {data.items.map((item, index) => {
          const trend = TRENDS[item.trend];
          const TrendIcon = trend?.icon;
          const color = AVATAR_COLORS[index % AVATAR_COLORS.length];
          const selectable = Boolean(onPick) && item.id !== null;
          const detail = [item.code, item.previous ? `antes ${fMetric(item.previous, metric)}` : null].filter(Boolean).join(' · ');
          return (
            <ListItemButton
              key={item.id ?? `none-${index}`}
              disabled={!selectable}
              onClick={selectable ? () => onPick(item) : undefined}
              sx={{ minHeight: 44, px: 1, gap: 1.5, borderRadius: 1, '&.Mui-disabled': { opacity: 1 } }}
            >
              <Avatar
                aria-hidden
                sx={{
                  width: 32,
                  height: 32,
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  bgcolor: `${color}.main`,
                  color: `${color}.contrastText`
                }}
              >
                {initialsOf(item.name)}
              </Avatar>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
                  {item.name}
                </Typography>
                {detail && (
                  <Typography variant="caption" color="text.secondary" component="p" sx={{ overflowWrap: 'anywhere' }}>
                    {detail}
                  </Typography>
                )}
              </Box>
              <Typography variant="body2" sx={{ fontWeight: 600, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                {fMetric(item, metric)}
              </Typography>
              {compare && (
                <Box sx={{ width: 20, display: 'flex', justifyContent: 'center', color: trend?.color }}>
                  {TrendIcon && <TrendIcon fontSize="small" titleAccess={trend.label} />}
                </Box>
              )}
            </ListItemButton>
          );
        })}
      </List>
    </>
  );
}

TrendList.propTypes = { data: PropTypes.object.isRequired, metric: PropTypes.string.isRequired, onPick: PropTypes.func };

export default function TopRankingKpi({
  dimension,
  fetcher = getSalesRankingAPI,
  compare = true,
  period,
  metric,
  icon,
  label,
  listTitle,
  emptyText,
  onSelect
}) {
  const [open, setOpen] = useState(false);
  const params = useMemo(
    () => ({ ...period, dimension, metric, limit: 10, ...(compare ? { compare: true } : {}) }),
    [period, dimension, metric, compare]
  );
  const { data } = useDashboardData(fetcher, params);
  const top = data?.items?.[0];
  const trend = top?.trend ? TRENDS[top.trend] : null;
  let value = '—';
  if (top) value = top.name;
  else if (data) value = emptyText;
  const detail = top ? [fMetric(top, metric), trend?.label].filter(Boolean).join(' · ') : '';

  return (
    <>
      <Kpi
        icon={icon}
        label={label}
        value={value}
        detail={detail}
        tone={trend && top.trend !== 'same' ? trend.color : undefined}
        onClick={top ? () => setOpen(true) : undefined}
        actionLabel={`${label}: ${value}. Ver los 10 primeros`}
        valueVariant="h4"
      />
      <ListDialog open={open} title={listTitle} subtitle="Los 10 primeros del periodo" onClose={() => setOpen(false)}>
        {data && (
          <TrendList
            data={data}
            metric={metric}
            onPick={
              onSelect
                ? (item) => {
                    setOpen(false);
                    onSelect({ type: dimension, id: String(item.id), label: item.name });
                  }
                : undefined
            }
          />
        )}
      </ListDialog>
    </>
  );
}

TopRankingKpi.propTypes = {
  dimension: PropTypes.string.isRequired,
  fetcher: PropTypes.func,
  compare: PropTypes.bool,
  period: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired,
  icon: PropTypes.elementType.isRequired,
  label: PropTypes.string.isRequired,
  listTitle: PropTypes.string.isRequired,
  emptyText: PropTypes.string.isRequired,
  onSelect: PropTypes.func
};
