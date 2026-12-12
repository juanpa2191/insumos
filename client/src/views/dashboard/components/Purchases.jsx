// Compras por proveedor (SPEC_TABLERO, fase 2, alcance 11 y decisión 21): compras confirmadas del
// periodo por día de confirmación, sin IVA (DESGLOSE_TABLERO_TABS, tarea 1). La gráfica y la tarjeta del
// proveedor al que más se compra abren las compras del proveedor; cada una, su detalle.
import PropTypes from 'prop-types';
import { useMemo, useRef, useState } from 'react';
import { Stack, Typography } from '@mui/material';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import StorefrontIcon from '@mui/icons-material/Storefront';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { getPurchasesRankingAPI, paginationDashboardPurchasesAPI } from 'api/requests/dashboardApi';
import useServerList from 'hooks/useServerList';
import MainCard from 'ui-component/cards/MainCard';
import DataTable from 'ui-component/extended/DataTable';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import PurchaseDetailDialog from 'views/purchasing/purchases/components/PurchaseDetailDialog';
import { METRICS } from '../dashboardOptions';
import ListDialog from './ListDialog';
import RankingView from './RankingView';
import TopRankingKpi from './TopRankingKpi';

const noop = () => {};
const purchasesText = (count) => `${count} ${count === 1 ? 'compra' : 'compras'}`;
const PERIOD_SHAPE = PropTypes.shape({ from: PropTypes.string, to: PropTypes.string });

/** Compras confirmadas con los filtros (`from`, `to`, `supId?`); cada una abre su detalle. */
export function PurchasesList({ filters }) {
  const detail = useRef(null);
  const list = useServerList(paginationDashboardPurchasesAPI, { filters });
  const columns = [
    {
      field: 'number',
      headerName: 'Compra',
      mobile: 'title',
      render: (row) => (
        <Stack sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {row.number} · Factura {row.invoiceNumber}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {fDateOnly(row.date)}
          </Typography>
        </Stack>
      )
    },
    { field: 'subtotal', headerName: 'Sin IVA', align: 'right', mobile: 'badge', render: (row) => fMoneyText(row.subtotal) },
    { field: 'total', headerName: 'Total', align: 'right', render: (row) => fMoneyText(row.total) }
  ];
  return (
    <>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey="purId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        loading={list.loading}
        actions={(row) => [
          { label: 'Ver compra', icon: <VisibilityIcon fontSize="small" />, tone: 'info', onClick: () => detail.current.show(row) }
        ]}
        emptyMessage="No hay compras con estos filtros."
      />
      <PurchaseDetailDialog ref={detail} onChanged={list.reload} onEdit={noop} />
    </>
  );
}

PurchasesList.propTypes = { filters: PropTypes.object.isRequired };

function SupplierPurchasesDialog({ supplier, period, onClose }) {
  const filters = useMemo(() => (supplier ? { from: period.from, to: period.to, supId: supplier.id } : {}), [supplier, period]);
  return (
    <ListDialog open={Boolean(supplier)} title="Compras del proveedor" subtitle={supplier?.label} onClose={onClose}>
      <PurchasesList filters={filters} />
    </ListDialog>
  );
}

SupplierPurchasesDialog.propTypes = { supplier: PropTypes.object, period: PERIOD_SHAPE.isRequired, onClose: PropTypes.func.isRequired };

/** Gráfica de compras por proveedor (pestaña Clientes y proveedores). */
export function PurchasesChartCard({ period, metric }) {
  const [selected, setSelected] = useState(null);
  const secondary = (item) =>
    [
      metric === METRICS.UNITS ? fMoneyText(item.value) : `${item.units.toLocaleString('es-CO')} und.`,
      purchasesText(item.purchasesCount)
    ].join(' · ');
  return (
    <MainCard
      icon={LocalShippingIcon}
      title="Compras por proveedor"
      description="Compras confirmadas en el periodo por día de confirmación, sin IVA."
      sx={{ mb: 0 }}
    >
      <RankingView
        compact
        dimension="supplier"
        fetcher={getPurchasesRankingAPI}
        period={period}
        metric={metric}
        onSelect={setSelected}
        secondary={secondary}
        title="compras por proveedor"
        emptyMessage="No hay compras confirmadas en el periodo."
      />
      <SupplierPurchasesDialog supplier={selected} period={period} onClose={() => setSelected(null)} />
    </MainCard>
  );
}

PurchasesChartCard.propTypes = { period: PERIOD_SHAPE.isRequired, metric: PropTypes.oneOf(Object.values(METRICS)).isRequired };

/** Tarjeta del proveedor al que más se compra; abre los 10 primeros y, de cada uno, sus compras. */
export function TopSupplierKpi({ period, metric }) {
  const [selected, setSelected] = useState(null);
  return (
    <>
      <TopRankingKpi
        dimension="supplier"
        fetcher={getPurchasesRankingAPI}
        compare={false}
        period={period}
        metric={metric}
        icon={StorefrontIcon}
        label="Proveedor al que más se compra"
        listTitle="Proveedores a los que más se compra"
        emptyText="Sin compras en el periodo"
        onSelect={setSelected}
      />
      <SupplierPurchasesDialog supplier={selected} period={period} onClose={() => setSelected(null)} />
    </>
  );
}

TopSupplierKpi.propTypes = { period: PERIOD_SHAPE.isRequired, metric: PropTypes.oneOf(Object.values(METRICS)).isRequired };
