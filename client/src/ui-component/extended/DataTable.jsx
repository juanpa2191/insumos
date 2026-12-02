// Listado paginado y ordenado en el servidor (DESIGN_SYSTEM, "Listado"). Por debajo de md pasa a
// tarjetas (móvil primero). En la tarjeta, cada columna cumple un papel según `mobile`:
// - 'title':  encabezado de la tarjeta (por defecto, la primera columna);
// - 'badge':  arriba a la derecha, junto a las acciones (el estado);
// - 'footer': línea pequeña al pie (la última modificación);
// - 'hidden': no se muestra en la tarjeta;
// - sin valor: dato en una grilla de dos columnas, con su etiqueta arriba.
// `columns` y `actions` deben ser estables (constante del módulo o useMemo; regla 13).
import PropTypes from 'prop-types';
import {
  Box,
  Card,
  CardContent,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  Typography,
  useMediaQuery
} from '@mui/material';
import { ROWS_PER_PAGE_OPTIONS } from 'utils/constants';
import TableActions from './TableActions';

const cellValue = (column, row) => (column.render ? column.render(row) : (row[column.field] ?? '—'));

export default function DataTable({
  columns,
  rows,
  rowKey,
  total,
  page,
  rowsPerPage,
  onPageChange,
  onRowsPerPageChange,
  sort,
  onSortChange,
  loading,
  actions,
  emptyMessage = 'No hay registros.',
  emptyAction
}) {
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down('md'));

  const toggleSort = (field) => onSortChange?.({ field, order: sort?.field === field && sort.order === 1 ? -1 : 1 });

  const empty = !loading && rows.length === 0 && (
    <Stack spacing={2} sx={{ py: 6, alignItems: 'center' }}>
      <Typography color="text.secondary">{emptyMessage}</Typography>
      {emptyAction}
    </Stack>
  );

  const pagination = (
    <TablePagination
      sx={{
        // En móvil: sin "Filas por página" y con la barra centrada, para que las flechas no se corten.
        '& .MuiTablePagination-toolbar': { px: { xs: 0, sm: 2 }, justifyContent: { xs: 'center', sm: 'flex-end' } },
        '& .MuiTablePagination-spacer': { display: { xs: 'none', sm: 'block' } }
      }}
      component="div"
      count={total}
      page={page}
      rowsPerPage={rowsPerPage}
      rowsPerPageOptions={isMobile ? [] : ROWS_PER_PAGE_OPTIONS}
      onPageChange={(_e, next) => onPageChange(next)}
      onRowsPerPageChange={(e) => onRowsPerPageChange(Number(e.target.value))}
      labelRowsPerPage="Filas por página"
      labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`}
      getItemAriaLabel={(type) =>
        ({ first: 'Primera página', last: 'Última página', next: 'Página siguiente', previous: 'Página anterior' })[type]
      }
    />
  );

  if (isMobile) {
    const titleColumn = columns.find((c) => c.mobile === 'title') ?? columns.find((c) => !c.mobile);
    const badges = columns.filter((c) => c.mobile === 'badge');
    const footers = columns.filter((c) => c.mobile === 'footer');
    const fields = columns.filter((c) => c !== titleColumn && !c.mobile);
    // En la tarjeta, un dato vacío sin render propio no ocupa lugar ("Descripción —").
    const hasValue = (column, row) => Boolean(column.render) || (row[column.field] !== null && row[column.field] !== undefined && row[column.field] !== '');
    return (
      <Box>
        {loading && <LinearProgress sx={{ mb: 1 }} />}
        {empty}
        <Stack spacing={1.5}>
          {rows.map((row) => (
            <Card key={row[rowKey]} variant="outlined">
              <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                  <Box sx={{ flex: 1, minWidth: 0, typography: 'subtitle1', overflowWrap: 'anywhere' }}>{cellValue(titleColumn, row)}</Box>
                  {badges.map((column) => (
                    <Box key={column.field} sx={{ flexShrink: 0 }}>
                      {cellValue(column, row)}
                    </Box>
                  ))}
                  {actions && (
                    <Box sx={{ flexShrink: 0, mt: -0.5, mr: -1 }}>
                      <TableActions actions={actions(row)} row={row} menu />
                    </Box>
                  )}
                </Stack>
                {fields.some((column) => hasValue(column, row)) && (
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 2, rowGap: 1.5, mt: 1.5 }}>
                    {fields.filter((column) => hasValue(column, row)).map((column) => (
                      <Box key={column.field} sx={{ minWidth: 0 }}>
                        <Typography variant="caption" color="text.secondary" component="div">
                          {column.headerName}
                        </Typography>
                        <Box sx={{ typography: 'body2', overflowWrap: 'anywhere', '& > *': { justifyContent: 'flex-start !important' } }}>
                          {cellValue(column, row)}
                        </Box>
                      </Box>
                    ))}
                  </Box>
                )}
                {footers.map((column) => (
                  <Box key={column.field} sx={{ mt: 1.5, pt: 1, borderTop: 1, borderColor: 'divider', typography: 'caption', color: 'text.secondary' }}>
                    {cellValue(column, row)}
                  </Box>
                ))}
              </CardContent>
            </Card>
          ))}
        </Stack>
        {pagination}
      </Box>
    );
  }

  return (
    <Box>
      <TableContainer sx={{ position: 'relative' }}>
        {loading && <LinearProgress sx={{ position: 'absolute', top: 0, left: 0, right: 0 }} />}
        <Table>
          <TableHead>
            <TableRow>
              {columns.map((column) => (
                <TableCell key={column.field} align={column.align} sx={{ width: column.width }}>
                  {column.sortable ? (
                    <TableSortLabel
                      active={sort?.field === column.field}
                      direction={sort?.field === column.field && sort.order === -1 ? 'desc' : 'asc'}
                      onClick={() => toggleSort(column.field)}
                    >
                      {column.headerName}
                    </TableSortLabel>
                  ) : (
                    column.headerName
                  )}
                </TableCell>
              ))}
              {actions && (
                <TableCell align="right" sx={{ width: '1%', whiteSpace: 'nowrap' }}>
                  Acciones
                </TableCell>
              )}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row[rowKey]} hover>
                {columns.map((column) => (
                  <TableCell key={column.field} align={column.align}>
                    {cellValue(column, row)}
                  </TableCell>
                ))}
                {actions && (
                  <TableCell align="right">
                    <TableActions actions={actions(row)} row={row} />
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {empty}
      {pagination}
    </Box>
  );
}

DataTable.propTypes = {
  columns: PropTypes.arrayOf(
    PropTypes.shape({
      field: PropTypes.string.isRequired,
      headerName: PropTypes.string.isRequired,
      render: PropTypes.func,
      sortable: PropTypes.bool,
      align: PropTypes.oneOf(['left', 'right', 'center']),
      width: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
      mobile: PropTypes.oneOf(['title', 'badge', 'footer', 'hidden'])
    })
  ).isRequired,
  rows: PropTypes.array.isRequired,
  rowKey: PropTypes.string.isRequired,
  total: PropTypes.number.isRequired,
  page: PropTypes.number.isRequired,
  rowsPerPage: PropTypes.number.isRequired,
  onPageChange: PropTypes.func.isRequired,
  onRowsPerPageChange: PropTypes.func.isRequired,
  sort: PropTypes.shape({ field: PropTypes.string, order: PropTypes.number }),
  onSortChange: PropTypes.func,
  loading: PropTypes.bool,
  actions: PropTypes.func,
  emptyMessage: PropTypes.node,
  emptyAction: PropTypes.node
};
