// Inicio: "Variación de precios" (docs/specs/SPEC_HISTORIAL_PRECIOS.md). Los productos comprados con su
// último costo, cuánto subió o bajó frente a la compra anterior y su precio de venta actual; tocar uno
// abre su historial. Solo con admin.products.priceHistory. En el inicio en pestañas
// (DESGLOSE_TABLERO_TABS) es una tarjeta con cuántos productos subieron de costo; la tabla abre en la ventana.
import { useMemo, useRef, useState } from 'react';
import { Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import TimelineIcon from '@mui/icons-material/Timeline';
import { paginationPriceChangesAPI } from 'api/requests/productsApi';
import useServerList from 'hooks/useServerList';
import DataTable from 'ui-component/extended/DataTable';
import SearchInput from 'ui-component/forms/SearchInput';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText, fPercentText } from 'utils/formatMoney';
import PriceHistoryDialog from 'views/admin/products/components/PriceHistoryDialog';
import PriceVariation from 'views/admin/products/components/PriceVariation';
import useDashboardData from '../useDashboardData';
import Kpi from './Kpi';
import ListDialog from './ListDialog';

const TRENDS = [
  { value: '', label: 'Todos' },
  { value: 'UP', label: 'Subieron' },
  { value: 'DOWN', label: 'Bajaron' },
  { value: 'SAME', label: 'Igual' }
];

const COLUMNS = [
  {
    field: 'name',
    headerName: 'Producto',
    mobile: 'title',
    render: (row) => (
      <Stack sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
          {row.code} · {row.name}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
          {[fDateOnly(row.lastPurchaseDate), row.supplierName].filter(Boolean).join(' · ')}
        </Typography>
      </Stack>
    )
  },
  { field: 'lastCost', headerName: 'Último costo', align: 'right', render: (row) => fMoneyText(row.lastCost) },
  { field: 'previousCost', headerName: 'Anterior', align: 'right', render: (row) => fMoneyText(row.previousCost) },
  {
    field: 'variationPercent',
    headerName: 'Variación',
    align: 'right',
    mobile: 'badge',
    render: (row) => <PriceVariation value={row.variationPercent} />
  },
  {
    field: 'salePrice',
    headerName: 'Precio de venta',
    align: 'right',
    render: (row) => (
      <Stack sx={{ alignItems: { xs: 'flex-start', md: 'flex-end' } }}>
        <span>{fMoneyText(row.salePrice)}</span>
        {row.marginPercent && (
          <Typography
            variant="caption"
            color={row.marginPercent.startsWith('-') ? 'error.main' : 'text.secondary'}
            sx={{ whiteSpace: 'nowrap' }}
          >
            {row.marginPercent.startsWith('-')
              ? `${fPercentText(row.marginPercent.slice(1))} por debajo`
              : `gana ${fPercentText(row.marginPercent)}`}
          </Typography>
        )}
      </Stack>
    )
  }
];

const UP_PARAMS = { trend: 'UP', first: 0, rows: 1 };

function PriceChangesList() {
  const history = useRef(null);
  const [search, setSearch] = useState('');
  const [trend, setTrend] = useState('');
  const filters = useMemo(() => ({ ...(search ? { search } : {}), ...(trend ? { trend } : {}) }), [search, trend]);
  const list = useServerList(paginationPriceChangesAPI, { filters, defaultSort: 'lastPurchaseDate', defaultOrder: -1 });

  return (
    <>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        spacing={2}
        sx={{ mb: 1, justifyContent: 'space-between', alignItems: { md: 'center' } }}
      >
        <SearchInput onSearch={setSearch} placeholder="Código o nombre" label="Buscar producto" sx={{ width: { xs: '100%', md: 280 } }} />
        <ToggleButtonGroup
          exclusive
          size="small"
          value={trend}
          onChange={(_e, value) => value !== null && setTrend(value)}
          aria-label="Tendencia del costo"
          sx={{ flexWrap: 'wrap' }}
        >
          {TRENDS.map((t) => (
            <ToggleButton key={t.value} value={t.value} sx={{ minHeight: 40, px: 1.5 }}>
              {t.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Stack>
      <DataTable
        columns={COLUMNS}
        rows={list.rows}
        rowKey="prdId"
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        loading={list.loading}
        actions={(row) => [
          {
            label: 'Historial de precios',
            icon: <TimelineIcon fontSize="small" />,
            tone: 'info',
            onClick: () => history.current.show(row.prdId)
          }
        ]}
        emptyMessage={search || trend ? 'Ningún producto coincide.' : 'Todavía no hay compras confirmadas.'}
      />
      <PriceHistoryDialog ref={history} />
    </>
  );
}

export default function PriceChangesKpi() {
  const [open, setOpen] = useState(false);
  const { data } = useDashboardData(paginationPriceChangesAPI, UP_PARAMS);
  const count = data?.total;
  return (
    <>
      <Kpi
        icon={TimelineIcon}
        label="Productos que subieron de costo"
        value={count === undefined ? '—' : count.toLocaleString('es-CO')}
        detail="Frente a su compra anterior. Toca para ver la variación de todos"
        tone={count > 0 ? 'error.main' : undefined}
        onClick={() => setOpen(true)}
        actionLabel="Ver la variación de precios de los productos"
      />
      <ListDialog
        open={open}
        title="Variación de precios"
        subtitle="Lo que cuesta comprar cada producto frente a la compra anterior"
        onClose={() => setOpen(false)}
      >
        <PriceChangesList />
      </ListDialog>
    </>
  );
}
