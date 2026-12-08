// Compras por proveedor (SPEC_TABLERO, fase 2, alcance 11 y decisión 21): compras confirmadas del
// periodo por fecha de factura, sin IVA. Tocar un proveedor abre sus compras; cada una, su detalle.
import PropTypes from 'prop-types';
import { useMemo, useRef, useState } from 'react';
import { Stack, Typography } from '@mui/material';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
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

const noop = () => {};
const purchasesText = (count) => `${count} ${count === 1 ? 'compra' : 'compras'}`;

function PurchasesList({ filters }) {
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
        actions={(row) => [{ label: 'Ver compra', icon: <VisibilityIcon fontSize="small" />, tone: 'info', onClick: () => detail.current.show(row) }]}
        emptyMessage="No hay compras con estos filtros."
      />
      <PurchaseDetailDialog ref={detail} onChanged={list.reload} onEdit={noop} />
    </>
  );
}

PurchasesList.propTypes = { filters: PropTypes.object.isRequired };

export default function PurchasesCard({ period, metric }) {
  const [selected, setSelected] = useState(null);
  const listFilters = useMemo(() => (selected ? { from: period.from, to: period.to, supId: selected.id } : {}), [selected, period]);
  const secondary = (item) => [metric === METRICS.UNITS ? fMoneyText(item.value) : `${item.units.toLocaleString('es-CO')} und.`, purchasesText(item.purchasesCount)].join(' · ');
  return (
    <MainCard icon={LocalShippingIcon} title="Compras por proveedor" description="Compras confirmadas en el periodo por fecha de factura, sin IVA.">
      <RankingView
        dimension="supplier"
        fetcher={getPurchasesRankingAPI}
        period={period}
        metric={metric}
        onSelect={setSelected}
        secondary={secondary}
        title="compras por proveedor"
        emptyMessage="No hay compras confirmadas en el periodo."
      />
      <ListDialog open={Boolean(selected)} title="Compras del proveedor" subtitle={selected?.label} onClose={() => setSelected(null)}>
        <PurchasesList filters={listFilters} />
      </ListDialog>
    </MainCard>
  );
}

PurchasesCard.propTypes = {
  period: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired
};
