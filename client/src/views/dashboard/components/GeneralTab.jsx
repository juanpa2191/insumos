// Pestaña General del inicio (DESGLOSE_TABLERO_TABS, tarea 5): tarjetas del periodo y dos líneas por
// día. Cada tarjeta se ve con su permiso y abre su detalle: el más vendido y el mejor cliente, sus 10
// primeros; las cifras de ventas, las ventas del periodo; la venta y la compra más grandes, su detalle;
// las compras, sus compras; las cuentas de cobro, las emitidas en el periodo. Tocar un día abre el detalle de ese día.
import PropTypes from 'prop-types';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Box, Skeleton, Stack, Typography } from '@mui/material';
import AttachMoneyIcon from '@mui/icons-material/AttachMoney';
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import GroupsIcon from '@mui/icons-material/Groups';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import PaymentsIcon from '@mui/icons-material/Payments';
import ReceiptIcon from '@mui/icons-material/Receipt';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import ShoppingBasketIcon from '@mui/icons-material/ShoppingBasket';
import ShowChartIcon from '@mui/icons-material/ShowChart';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import WorkspacePremiumIcon from '@mui/icons-material/WorkspacePremium';
import { getBillingSummaryAPI, getPurchasesSummaryAPI, getSalesGeneralAPI, getSalesSummaryAPI } from 'api/requests/dashboardApi';
import MainCard from 'ui-component/cards/MainCard';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText, fPercentText } from 'utils/formatMoney';
import PurchaseDetailDialog from 'views/purchasing/purchases/components/PurchaseDetailDialog';
import SaleDetailDialog from 'views/sales/sales/components/SaleDetailDialog';
import { fAxisMoney, METRICS } from '../dashboardOptions';
import useDashboardData from '../useDashboardData';
import Kpi from './Kpi';
import LineChart from './LineChart';
import ListDialog from './ListDialog';
import ChargeAccountsList from './ChargeAccountsList';
import { PurchasesList } from './Purchases';
import { SalesList } from './SalesDrillDialog';
import TopRankingKpi from './TopRankingKpi';

const NO_FILTERS = {};
const noop = () => {};
const countText = (count) => (count === undefined ? '—' : count.toLocaleString('es-CO'));

const variationText = (percent) => {
  if (percent === null || percent === undefined) return { text: 'Sin ventas en el periodo anterior', tone: undefined };
  if (percent.startsWith('-')) return { text: `${fPercentText(percent.slice(1))} menos que el periodo anterior`, tone: 'error.main' };
  return { text: `${fPercentText(percent)} más que el periodo anterior`, tone: /[1-9]/.test(percent) ? 'success.main' : undefined };
};

/** El día más alto de una serie, para la descripción accesible de la línea. */
const bestDay = (days, pick) => days.reduce((best, day) => (pick(day) > pick(best) ? day : best), days[0]);

function DailyCharts({ days, loading, onSelectDay }) {
  const dates = useMemo(() => days.map((day) => day.date), [days]);
  const counts = useMemo(() => days.map((day) => day.salesCount), [days]);
  // El texto del importe pasa a número solo para la geometría; lo que se lee sale del texto (DEC-024).
  const values = useMemo(() => days.map((day) => Number(day.value)), [days]);
  const formatCount = useCallback((index) => `${days[index].salesCount} ${days[index].salesCount === 1 ? 'venta' : 'ventas'}`, [days]);
  const formatValue = useCallback((index) => fMoneyText(days[index].value), [days]);
  const formatCountAxis = useCallback((v) => Math.round(v), []);

  if (loading && !days.length) return <Skeleton variant="rounded" height={260} />;
  const hasSales = days.some((day) => day.salesCount > 0);
  if (!hasSales) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
        No hay ventas despachadas en el periodo.
      </Typography>
    );
  }
  const topCount = bestDay(days, (day) => day.salesCount);
  const topValue = bestDay(days, (day) => Number(day.value));
  return (
    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, opacity: loading ? 0.6 : 1 }}>
      <MainCard
        icon={ShowChartIcon}
        title="Ventas por día"
        description="Cuántas ventas se despacharon cada día. Toca un día para ver su detalle."
        sx={{ mb: 0 }}
      >
        <LineChart
          dates={dates}
          values={counts}
          name="Ventas"
          formatValue={formatCount}
          formatAxis={formatCountAxis}
          onSelect={onSelectDay}
          ariaLabel={`Línea: ventas despachadas por día. El día con más ventas fue el ${fDateOnly(topCount.date)}, con ${topCount.salesCount}. Toca un día para ver sus ventas.`}
        />
      </MainCard>
      <MainCard
        icon={AttachMoneyIcon}
        title="Valor vendido por día"
        description="Sin IVA y menos devoluciones. Toca un día para ver su detalle."
        sx={{ mb: 0 }}
      >
        <LineChart
          dates={dates}
          values={values}
          name="Valor"
          formatValue={formatValue}
          formatAxis={fAxisMoney}
          onSelect={onSelectDay}
          ariaLabel={`Línea: valor vendido por día. El día más alto fue el ${fDateOnly(topValue.date)}, con ${fMoneyText(topValue.value)}. Toca un día para ver sus ventas.`}
        />
      </MainCard>
    </Box>
  );
}

DailyCharts.propTypes = { days: PropTypes.array.isRequired, loading: PropTypes.bool, onSelectDay: PropTypes.func.isRequired };

/** Margen bruto: solo con el permiso de costo (la respuesta trae canSeeCost). */
const marginCardOf = (now) => ({
  key: 'margin',
  icon: TrendingUpIcon,
  label: 'Margen bruto',
  value: now?.margin ? fMoneyText(now.margin) : '—',
  detail: now?.marginPercent ? `${fPercentText(now.marginPercent)} de lo vendido, sobre el costo del lote` : 'Sin costo registrado'
});

/** Tarjetas de ventas: netas, margen (con el permiso de costo), promedio, cuántas y la más grande. */
const salesCardsOf = ({ summary, general, openSales, openSale }) => {
  const now = summary?.current;
  const before = summary?.previous;
  const variation = now ? variationText(now.variationPercent) : { text: '' };
  const largestSale = general?.largestSale;
  const margin = summary?.canSeeCost ? [marginCardOf(now)] : [];
  let largestValue = '—';
  if (largestSale) largestValue = fMoneyText(largestSale.value);
  else if (general) largestValue = 'Sin ventas';
  return [
    {
      key: 'net',
      icon: PaymentsIcon,
      label: 'Ventas netas',
      value: now ? fMoneyText(now.value) : '—',
      detail: variation.text,
      tone: variation.tone,
      onClick: openSales,
      actionLabel: 'Ventas netas: ver las ventas del periodo'
    },
    ...margin,
    {
      key: 'average',
      icon: ShoppingBasketIcon,
      label: 'Promedio por venta',
      value: now ? fMoneyText(now.averageValue) : '—',
      detail: before?.averageValue ? `${fMoneyText(before.averageValue)} en el periodo anterior` : 'Sin IVA, menos devoluciones',
      onClick: openSales,
      actionLabel: 'Promedio por venta: ver las ventas del periodo'
    },
    {
      key: 'count',
      icon: ReceiptLongIcon,
      label: 'Ventas despachadas',
      value: now ? countText(now.salesCount) : '—',
      detail: before ? `${countText(before.salesCount)} en el periodo anterior` : '',
      onClick: openSales,
      actionLabel: 'Ventas despachadas: ver las ventas del periodo'
    },
    {
      key: 'largestSale',
      icon: WorkspacePremiumIcon,
      label: 'Venta más grande',
      value: largestValue,
      detail: largestSale ? [largestSale.number, largestSale.customerName, fDateOnly(largestSale.date)].filter(Boolean).join(' · ') : '',
      onClick: largestSale && openSale ? () => openSale(largestSale) : undefined,
      actionLabel: 'Ver la venta más grande'
    }
  ];
};

/** Tarjetas de compras: cuántas confirmadas y la más grande. */
const purchaseCardsOf = ({ purchases, openList, openPurchase }) => {
  const largest = purchases?.largestPurchase;
  let largestValue = '—';
  if (largest) largestValue = fMoneyText(largest.subtotal);
  else if (purchases) largestValue = 'Sin compras';
  return [
    {
      key: 'purchases',
      icon: LocalShippingIcon,
      label: 'Compras confirmadas',
      value: countText(purchases?.purchasesCount),
      detail: purchases ? `${fMoneyText(purchases.value)} sin IVA` : '',
      onClick: purchases?.purchasesCount ? openList : undefined,
      actionLabel: 'Ver las compras confirmadas del periodo'
    },
    {
      key: 'largestPurchase',
      icon: Inventory2Icon,
      label: 'Compra más grande',
      value: largestValue,
      detail: largest
        ? [largest.supplierName, `factura ${largest.invoiceNumber}`, fDateOnly(largest.date)].filter(Boolean).join(' · ')
        : '',
      onClick: largest ? () => openPurchase(largest) : undefined,
      actionLabel: 'Ver la compra más grande'
    }
  ];
};

const billingCardOf = ({ billing, openList }) => ({
  key: 'billing',
  icon: ReceiptIcon,
  label: 'Cuentas de cobro emitidas',
  value: countText(billing?.issuedCount),
  detail: 'Vigentes, por fecha de emisión',
  onClick: billing?.issuedCount ? openList : undefined,
  actionLabel: 'Ver las cuentas de cobro emitidas en el periodo'
});

export default function GeneralTab({ period, metric, can, onSelect }) {
  const saleDetail = useRef(null);
  const purchaseDetail = useRef(null);
  const [dialog, setDialog] = useState(null);
  const periodParams = useMemo(() => ({ from: period.from, to: period.to }), [period]);
  const { data: summary } = useDashboardData(getSalesSummaryAPI, periodParams, can.sales);
  const { data: general, loading: generalLoading } = useDashboardData(getSalesGeneralAPI, periodParams, can.sales);
  const { data: purchases } = useDashboardData(getPurchasesSummaryAPI, periodParams, can.purchases);
  const { data: billing } = useDashboardData(getBillingSummaryAPI, periodParams, can.billing);
  const days = general?.days ?? [];
  const openSales = () => setDialog('sales');
  const close = () => setDialog(null);

  const cards = [
    ...(can.sales
      ? salesCardsOf({ summary, general, openSales, openSale: can.saleDetail ? (sale) => saleDetail.current.show(sale) : null })
      : []),
    ...(can.purchases
      ? purchaseCardsOf({
          purchases,
          openList: () => setDialog('purchases'),
          openPurchase: (purchase) => purchaseDetail.current.show(purchase)
        })
      : []),
    ...(can.billing ? [billingCardOf({ billing, openList: () => setDialog('billing') })] : [])
  ];

  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' } }}>
        {can.sales && (
          <TopRankingKpi
            dimension="product"
            period={period}
            metric={metric}
            icon={EmojiEventsIcon}
            label="Producto más vendido"
            listTitle="Productos más vendidos"
            emptyText="Sin ventas en el periodo"
            onSelect={onSelect}
          />
        )}
        {can.sales && (
          <TopRankingKpi
            dimension="customer"
            period={period}
            metric={metric}
            icon={GroupsIcon}
            label="Cliente que más compra"
            listTitle="Clientes que más compran"
            emptyText="Sin ventas en el periodo"
            onSelect={onSelect}
          />
        )}
        {cards.map(({ key, ...card }) => (
          <Kpi key={key} {...card} />
        ))}
      </Box>

      {can.sales && (
        <DailyCharts
          days={days}
          loading={generalLoading}
          onSelectDay={(index) => days[index] && onSelect({ type: 'day', id: days[index].date })}
        />
      )}

      <ListDialog
        open={dialog === 'sales'}
        title="Ventas del periodo"
        subtitle={`Del ${fDateOnly(period.from)} al ${fDateOnly(period.to)}`}
        onClose={close}
      >
        <SalesList period={periodParams} filters={NO_FILTERS} metric={METRICS.VALUE} />
      </ListDialog>
      <ListDialog
        open={dialog === 'purchases'}
        title="Compras confirmadas"
        subtitle={`Del ${fDateOnly(period.from)} al ${fDateOnly(period.to)}`}
        onClose={close}
      >
        <PurchasesList filters={periodParams} />
      </ListDialog>
      <ListDialog
        open={dialog === 'billing'}
        title="Cuentas de cobro emitidas"
        subtitle={`Del ${fDateOnly(period.from)} al ${fDateOnly(period.to)}`}
        onClose={close}
      >
        <ChargeAccountsList period={periodParams} />
      </ListDialog>
      {can.saleDetail && <SaleDetailDialog ref={saleDetail} onChanged={noop} onEdit={noop} />}
      {can.purchases && <PurchaseDetailDialog ref={purchaseDetail} onChanged={noop} onEdit={noop} />}
    </Stack>
  );
}

GeneralTab.propTypes = {
  period: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired,
  can: PropTypes.shape({ sales: PropTypes.bool, purchases: PropTypes.bool, billing: PropTypes.bool, saleDetail: PropTypes.bool })
    .isRequired,
  onSelect: PropTypes.func.isRequired
};
