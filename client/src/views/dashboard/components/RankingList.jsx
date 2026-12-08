// Vista en texto de un ranking o de una serie (DESIGN_SYSTEM, "Gráficos"): cada renglón es la cifra
// exacta y abre su detalle (salvo `selectable: false`, p. ej. "Sin marca"). Áreas táctiles de 44 px.
import PropTypes from 'prop-types';
import { Box, List, ListItemButton, Stack, Typography } from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { fMoneyText, fPercentText } from 'utils/formatMoney';
import { fMetric, METRICS } from '../dashboardOptions';

export default function RankingList({ rows, metric, onSelect, numbered = true, footer }) {
  const secondary = (row) => {
    if (row.secondary !== undefined) return row.secondary;
    const parts = [metric === METRICS.UNITS ? fMoneyText(row.value) : `${row.units.toLocaleString('es-CO')} und.`];
    if (row.salesCount !== undefined) parts.push(`${row.salesCount} ${row.salesCount === 1 ? 'venta' : 'ventas'}`);
    if (row.margin) {
      const percent = row.marginPercent ? ` (${fPercentText(row.marginPercent)})` : '';
      parts.push(`margen ${fMoneyText(row.margin)}${percent}`);
    }
    return parts.join(' · ');
  };
  return (
    <List dense disablePadding>
      {rows.map((row, index) => (
        <ListItemButton key={row.key} onClick={onSelect && row.selectable !== false ? () => onSelect(row, index) : undefined} disabled={!onSelect || row.selectable === false} sx={{ minHeight: 44, px: 1, borderRadius: 1, gap: 1 }}>
          {numbered && (
            <Typography variant="caption" color="text.secondary" sx={{ width: 20, flexShrink: 0, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
              {index + 1}
            </Typography>
          )}
          <Stack sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
              {row.title}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
              {[row.subtitle, secondary(row)].filter(Boolean).join(' · ')}
            </Typography>
          </Stack>
          <Typography variant="body2" sx={{ fontWeight: 600, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
            {fMetric(row, metric)}
          </Typography>
          {onSelect && row.selectable !== false && <ChevronRightIcon fontSize="small" color="action" />}
        </ListItemButton>
      ))}
      {footer && <Box sx={{ px: 1, pt: 1 }}>{footer}</Box>}
    </List>
  );
}

RankingList.propTypes = {
  rows: PropTypes.arrayOf(
    PropTypes.shape({
      key: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
      title: PropTypes.string.isRequired,
      subtitle: PropTypes.string,
      value: PropTypes.string.isRequired,
      units: PropTypes.number.isRequired,
      salesCount: PropTypes.number,
      margin: PropTypes.string,
      marginPercent: PropTypes.string,
      secondary: PropTypes.string,
      selectable: PropTypes.bool
    })
  ).isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired,
  onSelect: PropTypes.func,
  numbered: PropTypes.bool,
  footer: PropTypes.node
};
