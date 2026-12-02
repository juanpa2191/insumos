// Pantalla de un catálogo (DEC-021): compone lo existente con la forma de ProfilePage. MainCard,
// filtros (DEC-022), pestañas por estado con conteo, DataTable con acciones por permiso (editar,
// activar/desactivar, eliminar con confirmación) y el diálogo de crear y editar. Después de cada
// escritura recarga la página actual, para que los conteos y las pestañas sigan exactos.
//
// Extensiones: `dialog` (un diálogo propio con la misma interfaz que MasterDialog: newItem() y
// editItem(row)), `exportRequest` (botón Exportar, DEC-027, con su permiso `<base>.export`) y
// `filterOptionsRequest` (DEC-040: los campos de filtro con `facet: true` toman sus opciones del
// servidor, según los datos y los demás filtros, y se vuelven a pedir con cada recarga del listado) y
// `extraActions` ((row) => acciones propias del catálogo, antes de las de siempre).
import PropTypes from 'prop-types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Stack } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ToggleOnIcon from '@mui/icons-material/ToggleOn';
import ToggleOffIcon from '@mui/icons-material/ToggleOff';
import useCanDo from 'hooks/useCanDo';
import useListFilters from 'hooks/useListFilters';
import useServerList from 'hooks/useServerList';
import MainCard from 'ui-component/cards/MainCard';
import DataTable from 'ui-component/extended/DataTable';
import ExportButton from 'ui-component/extended/ExportButton';
import FilterButton from 'ui-component/extended/FilterButton';
import LastModifiedCell from 'ui-component/extended/LastModifiedCell';
import MasterDialog from 'ui-component/extended/MasterDialog';
import StatusChip from 'ui-component/extended/StatusChip';
import StatusTabs from 'ui-component/extended/StatusTabs';
import { STATUS } from 'utils/constants';
import { apiErrorMessage, showError, showSuccess } from 'services/ToastService';

const TRAILING_COLUMNS = [
  { field: 'status', headerName: 'Estado', sortable: true, mobile: 'badge', render: (row) => <StatusChip staId={row.staId} /> },
  {
    field: 'updatedAt',
    headerName: 'Última modificación',
    sortable: true,
    mobile: 'footer',
    render: (row) => <LastModifiedCell name={row.updatedByName} date={row.updatedAt} />
  }
];

export default function MasterPage({
  title,
  description,
  icon,
  label,
  plural,
  feminine = false,
  api,
  permissionBase,
  columns,
  filterFields,
  formFields = [],
  defaultSort = 'name',
  rowLabel,
  dialog: CustomDialog,
  exportRequest,
  exportFileName,
  filterOptionsRequest,
  extraActions
}) {
  const canDo = useCanDo();
  const dialog = useRef(null);
  const filters = useListFilters();
  const list = useServerList(api.pagination, { filters: filters.applied, defaultSort });
  const { reload } = list;
  const allColumns = useMemo(() => [...columns, ...TRAILING_COLUMNS], [columns]);
  const the = feminine ? 'la' : 'el';
  const [facets, setFacets] = useState({});
  const facetParams = JSON.stringify({ ...filters.applied, staId: list.staId });

  // Opciones de los desplegables (DEC-040): con los mismos filtros del listado, después de cada carga.
  useEffect(() => {
    if (!filterOptionsRequest || list.loading) return undefined;
    let current = true;
    filterOptionsRequest(JSON.parse(facetParams))
      .then(({ data }) => current && setFacets(data))
      .catch((err) => current && showError(apiErrorMessage(err, 'No se pudieron cargar las opciones de los filtros.')));
    return () => {
      current = false;
    };
  }, [filterOptionsRequest, facetParams, list.loading]);

  const fields = useMemo(
    () =>
      filterFields.map((field) =>
        field.facet
          ? { ...field, options: (facets[field.key] ?? []).map((o) => ({ value: o.value, label: `${o.label} (${o.count})` })) }
          : field
      ),
    [filterFields, facets]
  );

  const run = useCallback(
    async (request, fallback) => {
      try {
        const { data } = await request();
        showSuccess(data.message);
        reload();
      } catch (err) {
        showError(apiErrorMessage(err, fallback));
      }
    },
    [reload]
  );

  const actions = useCallback(
    (row) => {
      const active = row.staId === STATUS.ACTIVE;
      const id = row[api.idField];
      return [
        ...(extraActions ? extraActions(row) : []),
        {
          label: 'Editar',
          icon: <EditIcon fontSize="small" />,
          tone: 'edit',
          hidden: !canDo(`${permissionBase}.edit`),
          onClick: () => dialog.current.editItem(row)
        },
        {
          label: active ? 'Desactivar' : 'Activar',
          icon: active ? <ToggleOffIcon fontSize="small" /> : <ToggleOnIcon fontSize="small" />,
          tone: active ? 'neutral' : 'success',
          hidden: !canDo(`${permissionBase}.changeStatus`),
          confirm: active
            ? (r) => ({
                title: `¿Desactivar ${the} ${label} ${rowLabel(r)}?`,
                message: `${feminine ? 'Inactiva' : 'Inactivo'}, deja de aparecer en los selectores. Se puede activar de nuevo.`,
                confirmText: 'Desactivar'
              })
            : undefined,
          onClick: () => run(() => api.changeStatus(id, active ? STATUS.INACTIVE : STATUS.ACTIVE), 'No se pudo cambiar el estado.')
        },
        {
          label: 'Eliminar',
          icon: <DeleteIcon fontSize="small" />,
          tone: 'danger',
          hidden: !canDo(`${permissionBase}.delete`),
          confirm: (r) => ({
            title: `¿Eliminar ${the} ${label} ${rowLabel(r)}?`,
            message: `${feminine ? 'La' : 'El'} ${label} deja de estar disponible. La acción queda registrada.`,
            confirmText: 'Eliminar'
          }),
          onClick: () => run(() => api.remove(id), `No se pudo eliminar ${the} ${label}.`)
        }
      ];
    },
    [api, canDo, extraActions, feminine, label, permissionBase, rowLabel, run, the]
  );

  const canCreate = canDo(`${permissionBase}.create`);
  const canExport = Boolean(exportRequest) && canDo(`${permissionBase}.export`);
  const hasFilters = filters.activeCount > 0 || list.staId !== null;
  const newLabel = `${feminine ? 'Nueva' : 'Nuevo'} ${label}`;

  const exportParams = useMemo(
    () => ({ ...filters.applied, staId: list.staId, sortField: list.sort.field, sortOrder: list.sort.order }),
    [filters.applied, list.staId, list.sort]
  );

  const headerActions = useMemo(
    () => (
      <Stack direction="row" spacing={1}>
        {canExport && (
          <ExportButton request={exportRequest} params={exportParams} disabled={list.loading || list.total === 0} fileName={exportFileName} />
        )}
        {canCreate && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => dialog.current.newItem()}>
            {newLabel}
          </Button>
        )}
      </Stack>
    ),
    [canCreate, canExport, exportFileName, exportParams, exportRequest, list.loading, list.total, newLabel]
  );

  const emptyAction = useMemo(
    () =>
      canCreate && (
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => dialog.current.newItem()}>
          {newLabel}
        </Button>
      ),
    [canCreate, newLabel]
  );

  return (
    <MainCard icon={icon} title={title} description={description} actions={headerActions} hideTitleOnMobile>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, mb: 1 }}
      >
        <FilterButton fields={fields} filters={filters} />
        <Box sx={{ overflowX: 'auto' }}>
          <StatusTabs value={list.staId} onChange={list.setStaId} counts={list.statusCounts} />
        </Box>
      </Stack>
      <DataTable
        columns={allColumns}
        rows={list.rows}
        rowKey={api.idField}
        total={list.total}
        page={list.page}
        rowsPerPage={list.rowsPerPage}
        onPageChange={list.setPage}
        onRowsPerPageChange={list.setRowsPerPage}
        sort={list.sort}
        onSortChange={list.setSort}
        loading={list.loading}
        actions={actions}
        emptyMessage={hasFilters ? `Ningún registro coincide con los filtros.` : `Todavía no hay ${plural}.`}
        emptyAction={!hasFilters && emptyAction}
      />
      {CustomDialog ? (
        <CustomDialog ref={dialog} onSaved={reload} />
      ) : (
        <MasterDialog ref={dialog} api={api} label={label} feminine={feminine} formFields={formFields} onSaved={reload} />
      )}
    </MainCard>
  );
}

MasterPage.propTypes = {
  title: PropTypes.string.isRequired,
  description: PropTypes.node,
  icon: PropTypes.elementType,
  label: PropTypes.string.isRequired,
  plural: PropTypes.string.isRequired,
  feminine: PropTypes.bool,
  api: PropTypes.object.isRequired,
  permissionBase: PropTypes.string.isRequired,
  columns: PropTypes.array.isRequired,
  filterFields: PropTypes.array.isRequired,
  formFields: PropTypes.array,
  defaultSort: PropTypes.string,
  rowLabel: PropTypes.func.isRequired,
  dialog: PropTypes.elementType,
  exportRequest: PropTypes.func,
  exportFileName: PropTypes.string,
  filterOptionsRequest: PropTypes.func,
  extraActions: PropTypes.func
};
