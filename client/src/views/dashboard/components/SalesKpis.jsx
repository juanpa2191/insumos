// Indicadores del periodo (SPEC_TABLERO, alcance 1): cifras del servidor, completas, con lo que cuenta
// cada una y la comparación con el periodo anterior de igual duración. Mientras cargan, "—".
import PropTypes from 'prop-types';
import { useMemo } from 'react';
import { Box } from '@mui/material';
import PaymentsIcon from '@mui/icons-material/Payments';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import ShoppingBasketIcon from '@mui/icons-material/ShoppingBasket';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import { getSalesSummaryAPI } from 'api/requests/dashboardApi';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText, fPercentText } from 'utils/formatMoney';
import useDashboardData from '../useDashboardData';
import Kpi from './Kpi';


const variationText = (percent) => {
  if (percent === null || percent === undefined) return { text: 'Sin ventas en el periodo anterior', tone: undefined };
  if (percent.startsWith('-')) return { text: `${fPercentText(percent.slice(1))} menos que el periodo anterior`, tone: 'error.main' };
  return { text: `${fPercentText(percent)} más que el periodo anterior`, tone: /[1-9]/.test(percent) ? 'success.main' : undefined };
};

export default function SalesKpis({ period }) {
  const params = useMemo(() => ({ from: period.from, to: period.to }), [period]);
  const { data } = useDashboardData(getSalesSummaryAPI, params);
  const now = data?.current;
  const before = data?.previous;
  const variation = now ? variationText(now.variationPercent) : { text: '' };
  const previousRange = before ? `del ${fDateOnly(before.from)} al ${fDateOnly(before.to)}` : '';

  const cards = [
    { key: 'value', icon: PaymentsIcon, label: 'Ventas netas', value: now ? fMoneyText(now.value) : '—', detail: variation.text, tone: variation.tone },
    {
      key: 'count',
      icon: ReceiptLongIcon,
      label: 'Ventas despachadas',
      value: now ? now.salesCount.toLocaleString('es-CO') : '—',
      detail: before ? `${before.salesCount.toLocaleString('es-CO')} ${previousRange}` : ''
    },
    {
      key: 'average',
      icon: ShoppingBasketIcon,
      label: 'Valor promedio por venta',
      value: now ? fMoneyText(now.averageValue) : '—',
      detail: before?.averageValue ? `${fMoneyText(before.averageValue)} en el periodo anterior` : 'Sin IVA, menos devoluciones'
    }
  ];
  if (data?.canSeeCost) {
    cards.push({
      key: 'margin',
      icon: TrendingUpIcon,
      label: 'Margen bruto',
      value: now?.margin ? fMoneyText(now.margin) : '—',
      detail: now?.marginPercent ? `${fPercentText(now.marginPercent)} de lo vendido, sobre el costo del lote` : 'Sin costo registrado'
    });
  }

  return (
    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: `repeat(${cards.length}, 1fr)` } }}>
      {cards.map(({ key, ...card }) => (
        <Kpi key={key} {...card} />
      ))}
    </Box>
  );
}

SalesKpis.propTypes = { period: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired };
