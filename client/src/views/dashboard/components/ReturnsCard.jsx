// Devoluciones (SPEC_TABLERO, fase 2, alcance 9 y decisión 16): lo devuelto en notas crédito emitidas
// en el periodo, por producto, motivo o cliente. Tocar uno abre sus notas; cada nota abre su venta.
import PropTypes from 'prop-types';
import { useMemo, useRef, useState } from 'react';
import { Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import AssignmentReturnIcon from '@mui/icons-material/AssignmentReturn';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { getReturnsRankingAPI, getReturnsSummaryAPI, paginationReturnsAPI } from 'api/requests/dashboardApi';
import useCanDo from 'hooks/useCanDo';
import useServerList from 'hooks/useServerList';
import MainCard from 'ui-component/cards/MainCard';
import DataTable from 'ui-component/extended/DataTable';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import SaleDetailDialog from 'views/sales/sales/components/SaleDetailDialog';
import { fMetric, METRICS } from '../dashboardOptions';
import useDashboardData from '../useDashboardData';
import ListDialog from './ListDialog';
import RankingView from './RankingView';

const DIMENSIONS = [
  { value: 'product', label: 'Producto', filter: 'prdId' },
  { value: 'reason', label: 'Motivo', filter: 'trrId' },
  { value: 'customer', label: 'Cliente', filter: 'cusId' }
];

const noop = () => {};
const notesText = (count) => `${count} ${count === 1 ? 'nota' : 'notas'}`;

function ReturnsList({ filters, metric }) {
  const canDo = useCanDo();
  const detail = useRef(null);
  const list = useServerList(paginationReturnsAPI, { filters });
  const canSeeSale = canDo('sales.sales.view');
  const columns = [
    {
      field: 'number',
      headerName: 'Nota crédito',
      mobile: 'title',
      render: (row) => (
        <Stack sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {row.number}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
            {[fDateOnly(row.date), row.customerName].filter(Boolean).join(' · ')}
          </Typography>
        </Stack>
      )
    },
    { field: 'reasonName', headerName: 'Motivo', render: (row) => row.reasonName ?? 'Sin motivo' },
    { field: 'saleNumber', headerName: 'Venta', render: (row) => row.saleNumber ?? '' },
    { field: 'metric', headerName: 'Devuelto', align: 'right', mobile: 'badge', render: (row) => fMetric(row, metric) }
  ];
  return (
    <>
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey="bdoId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        loading={list.loading}
        actions={
          canSeeSale
            ? (row) => (row.salId ? [{ label: 'Ver venta', icon: <VisibilityIcon fontSize="small" />, tone: 'info', onClick: () => detail.current.show(row) }] : [])
            : undefined
        }
        emptyMessage="No hay notas con estos filtros."
      />
      {canSeeSale && <SaleDetailDialog ref={detail} onChanged={list.reload} onEdit={noop} />}
    </>
  );
}

ReturnsList.propTypes = { filters: PropTypes.object.isRequired, metric: PropTypes.string.isRequired };

export default function ReturnsCard({ period, metric }) {
  const [dimension, setDimension] = useState(DIMENSIONS[0].value);
  const [selected, setSelected] = useState(null);
  const summaryParams = useMemo(() => ({ from: period.from, to: period.to }), [period]);
  const { data: summary } = useDashboardData(getReturnsSummaryAPI, summaryParams);
  const current = DIMENSIONS.find((option) => option.value === dimension);
  const listFilters = useMemo(
    () => (selected ? { from: period.from, to: period.to, [DIMENSIONS.find((option) => option.value === selected.type).filter]: selected.id } : {}),
    [selected, period]
  );
  const secondary = (item) => [metric === METRICS.UNITS ? fMoneyText(item.value) : `${item.units.toLocaleString('es-CO')} und.`, notesText(item.notesCount)].join(' · ');

  return (
    <MainCard icon={AssignmentReturnIcon} title="Devoluciones" description="Notas crédito con devolución emitidas en el periodo, sin IVA. En las ventas netas restan en el mes de la venta.">
      <Typography variant="body2" sx={{ mb: 1 }}>
        {summary ? `${fMoneyText(summary.value)} · ${summary.units.toLocaleString('es-CO')} und. · ${notesText(summary.notesCount)}` : '—'}
      </Typography>
      <ToggleButtonGroup exclusive size="small" value={dimension} onChange={(_e, value) => value && setDimension(value)} aria-label="Devoluciones por" sx={{ mb: 1, flexWrap: 'wrap' }}>
        {DIMENSIONS.map((option) => (
          <ToggleButton key={option.value} value={option.value} sx={{ minHeight: 40, px: 1.5 }}>
            {option.label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <RankingView
        dimension={dimension}
        fetcher={getReturnsRankingAPI}
        period={period}
        metric={metric}
        onSelect={setSelected}
        secondary={secondary}
        title={`devoluciones por ${current.label.toLowerCase()}`}
        emptyMessage="No hay devoluciones en el periodo."
      />
      <ListDialog open={Boolean(selected)} title="Notas crédito con devolución" subtitle={selected?.label} onClose={() => setSelected(null)}>
        <ReturnsList filters={listFilters} metric={metric} />
      </ListDialog>
    </MainCard>
  );
}

ReturnsCard.propTypes = {
  period: PropTypes.shape({ from: PropTypes.string, to: PropTypes.string }).isRequired,
  metric: PropTypes.oneOf(Object.values(METRICS)).isRequired
};
