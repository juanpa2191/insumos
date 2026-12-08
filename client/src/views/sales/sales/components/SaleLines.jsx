// Líneas de la venta como tabla editable (EditableList): una fila por producto y lote, con lote,
// cantidad, precio y, si alguna línea es de un equipo, la columna de seriales. En el teléfono, una tarjeta por
// línea. El lote se elige entre los que tienen existencia (FEFO, el que vence primero arriba); un lote
// vencido se ve pero no se puede elegir (SPEC_VENTAS, decisión 6). Un servicio (domicilio) no lleva lote.
// El total de la línea lo calcula el servidor (DEC-024). Con admin.products.editPrice, la columna
// "% ganancia" sobre el costo del lote, enlazada con el precio, bajo el producto su costo y su precio
// actual (en rojo si se vende por debajo del costo), y la columna "Actualizar producto", que pasa el
// precio al producto al despachar (SPEC_PRECIO_GANANCIA). Todo en una fila (lista compacta).
import PropTypes from 'prop-types';
import { useEffect, useState } from 'react';
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { Autocomplete, Box, Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { getLotSerialsAPI } from 'api/requests/salesApi';
import EditableList from 'ui-component/forms/EditableList';
import MoneyField from 'ui-component/forms/MoneyField';
import { identityText } from 'utils/lotIdentity';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import { ProfitPercentField, SalePriceField } from 'views/admin/products/components/SalePriceInputs';
import { EXPIRY_COLORS, takenByLot } from '../saleOptions';

const QUANTITY = /^[1-9]\d{0,6}$/;

/** Valor de un campo de la línea, que se vuelve a dibujar cuando cambia. */
const useLine = (index, key) => useWatch({ name: `lines.${index}.${key}` });

/** Lo que las demás líneas de la venta ya toman de cada lote: lo que queda es la existencia menos eso. */
const useTakenByOthers = (index) => {
  const all = useWatch({ name: 'lines' });
  return takenByLot(all ?? [], index);
};

const lotText = (lot) => [lot.lotNumber ? `Lote ${lot.lotNumber}` : 'Sin lote', lot.expiryDate && `vence ${fDateOnly(lot.expiryDate)}`].filter(Boolean).join(' · ');

/** Costo del lote de la línea (sin IVA): solo llega con el permiso de cambiar el precio. */
function useLotCost(index, lotsByProduct) {
  const prdId = useLine(index, 'prdId');
  const lotId = useLine(index, 'lotId');
  return (lotsByProduct[prdId] ?? []).find((l) => l.lotId === lotId)?.unitCost ?? null;
}

/**
 * Producto de la línea y su total (en la tabla; en el teléfono va en el título de la tarjeta). Con el
 * permiso, el costo del lote y el precio de venta actual del producto, en rojo si esta venta queda por
 * debajo del costo (el % lo calcula el servidor).
 */
function ProductCell({ index, amounts, canEditPrice, lotsByProduct }) {
  const code = useLine(index, 'code');
  const name = useLine(index, 'name');
  const currentSalePrice = useLine(index, 'currentSalePrice');
  const profitPercent = useLine(index, 'profitPercent');
  const cost = useLotCost(index, lotsByProduct);
  const below = typeof profitPercent === 'string' && profitPercent.startsWith('-');
  return (
    <Stack sx={{ pt: { md: 0.25 } }}>
      <Typography variant="subtitle2" sx={{ overflowWrap: 'anywhere', fontSize: { md: '0.8125rem' }, lineHeight: 1.3 }}>
        {code} · {name}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.3 }}>
        Total {amounts ? fMoneyText(amounts.total) : '—'}
      </Typography>
      {canEditPrice && (
        <Typography variant="caption" color={below ? 'error.main' : 'text.secondary'} sx={{ lineHeight: 1.3 }}>
          {[cost && `Costo ${fMoneyText(cost)}`, `Venta actual ${fMoneyText(currentSalePrice)}`].filter(Boolean).join(' · ')}
          {below && ' · por debajo del costo'}
        </Typography>
      )}
    </Stack>
  );
}

ProductCell.propTypes = {
  index: PropTypes.number.isRequired,
  amounts: PropTypes.shape({ total: PropTypes.string }),
  canEditPrice: PropTypes.bool,
  lotsByProduct: PropTypes.object.isRequired
};

/**
 * Lote de la línea entre los que tienen existencia. Si el lote guardado en el borrador ya no tiene
 * existencia, se sigue mostrando para que se vea qué cambió. Un lote que las demás líneas ya toman completo
 * no se ofrece; cada lote dice cuánto queda. Al cambiar de lote, la pantalla reparte lo que no alcance.
 */
function LotCell({ index, label, lots, onLotChange }) {
  const { setValue } = useFormContext();
  const tracksStock = useLine(index, 'tracksStock');
  const lotId = useLine(index, 'lotId');
  const lotNumber = useLine(index, 'lotNumber');
  const expiryDate = useLine(index, 'expiryDate');
  const taken = useTakenByOthers(index);
  if (!tracksStock) {
    return (
      <Typography variant="body2" color="text.disabled" sx={{ pt: { md: 1 } }} aria-label="Servicio: sin lote">
        Servicio
      </Typography>
    );
  }
  const remaining = lots
    .map((l) => ({ ...l, free: l.stock - (taken.get(l.lotId) ?? 0) }))
    .filter((l) => l.lotId === lotId || l.free > 0);
  const options =
    lotId && !lots.some((l) => l.lotId === lotId) ? [{ lotId, lotNumber, expiryDate, stock: 0, free: 0, sellable: false, missing: true }, ...remaining] : remaining;
  const current = options.find((l) => l.lotId === lotId);

  return (
    <TextField
      select
      fullWidth
      size="small"
      label={label}
      value={lotId ?? ''}
      // El valor elegido en una sola línea, a la altura de los demás campos; la existencia va bajo la cantidad.
      slotProps={{ select: { renderValue: () => (current ? lotText(current) : '') } }}
      error={!lotId || Boolean(current?.missing)}
      // Marca, laboratorio y registro del lote (DESGLOSE_LOTE_MARCA_REGISTRO).
      helperText={(!lotId && 'Requerido para despachar.') || (current?.missing && 'Sin existencia: elige otro.') || identityText(current) || undefined}
      onChange={(e) => {
        const lot = lots.find((l) => l.lotId === Number(e.target.value));
        if (!lot) return;
        setValue(`lines.${index}.lotId`, lot.lotId, { shouldDirty: true });
        setValue(`lines.${index}.lotNumber`, lot.lotNumber, { shouldDirty: true });
        setValue(`lines.${index}.expiryDate`, lot.expiryDate, { shouldDirty: true });
        setValue(`lines.${index}.serIds`, [], { shouldDirty: true });
        onLotChange(index);
      }}
    >
      {options.map((lot) => (
        <MenuItem key={lot.lotId} value={lot.lotId} disabled={!lot.sellable}>
          <Stack>
            <Typography variant="body2">{lotText(lot)}</Typography>
            <Typography variant="caption" color={lot.expiryState ? `${EXPIRY_COLORS[lot.expiryState]}.main` : 'text.secondary'}>
              {[lot.free === 1 ? '1 disponible' : `${lot.free} disponibles`, lot.free !== lot.stock && `${lot.stock} en existencia`, lot.expiryState && lot.expiryState !== 'OK' && lot.expiryState !== 'NO_EXPIRY' && lot.expiryName]
                .filter(Boolean)
                .join(' · ')}
            </Typography>
            {identityText(lot) && (
              <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                {identityText(lot)}
              </Typography>
            )}
          </Stack>
        </MenuItem>
      ))}
    </TextField>
  );
}

LotCell.propTypes = {
  index: PropTypes.number.isRequired,
  label: PropTypes.string.isRequired,
  lots: PropTypes.arrayOf(PropTypes.shape({ lotId: PropTypes.number, lotNumber: PropTypes.string, stock: PropTypes.number })).isRequired,
  onLotChange: PropTypes.func.isRequired
};

/**
 * Cantidad con lo que queda del lote como ayuda (la existencia menos lo que toman las demás líneas); al salir
 * del campo, la pantalla reparte lo que no alcance.
 */
function QuantityCell({ name, label, index, stockOf, onQuantityBlur }) {
  const lotId = useLine(index, 'lotId');
  const tracksStock = useLine(index, 'tracksStock');
  const taken = useTakenByOthers(index);
  const stock = tracksStock && lotId ? Math.max(stockOf(lotId) - (taken.get(Number(lotId)) ?? 0), 0) : null;
  return (
    <Controller
      name={name}
      rules={{ required: 'Requerida.', pattern: { value: QUANTITY, message: 'Entero > 0.' } }}
      render={({ field, fieldState }) => (
        <TextField
          {...field}
          value={field.value ?? ''}
          onBlur={() => {
            field.onBlur();
            onQuantityBlur(index);
          }}
          fullWidth
          size="small"
          label={label}
          required
          error={Boolean(fieldState.error)}
          helperText={fieldState.error?.message ?? (stock !== null ? `de ${stock}` : undefined)}
          slotProps={{ htmlInput: { inputMode: 'numeric' } }}
        />
      )}
    />
  );
}

QuantityCell.propTypes = {
  name: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  index: PropTypes.number.isRequired,
  stockOf: PropTypes.func.isRequired,
  onQuantityBlur: PropTypes.func.isRequired
};

/** Seriales del lote que salen con un equipo (opcionales), en su columna. */
function SerialsCell({ index, label }) {
  const { setValue } = useFormContext();
  const usesSerial = useLine(index, 'usesSerial');
  const lotId = useLine(index, 'lotId');
  const serIds = useLine(index, 'serIds') ?? [];
  const quantity = useLine(index, 'quantity');
  const [serials, setSerials] = useState([]);

  useEffect(() => {
    if (!usesSerial || !lotId) {
      setSerials([]);
      return undefined;
    }
    let current = true;
    getLotSerialsAPI(lotId)
      .then(({ data }) => current && setSerials(data))
      .catch(() => current && setSerials([]));
    return () => {
      current = false;
    };
  }, [usesSerial, lotId]);

  if (!usesSerial) return null;
  if (!lotId) {
    return (
      <Typography variant="body2" color="text.disabled" sx={{ pt: { md: 1 } }}>
        Elige el lote
      </Typography>
    );
  }
  const chosen = serials.filter((s) => serIds.includes(s.serId));
  const max = Number.parseInt(quantity, 10) || 0;

  return (
    <Autocomplete
      multiple
      size="small"
      options={serials}
      value={chosen}
      getOptionLabel={(s) => s.serial}
      isOptionEqualToValue={(a, b) => a.serId === b.serId}
      getOptionDisabled={(s) => chosen.length >= max && !serIds.includes(s.serId)}
      onChange={(_e, value) => setValue(`lines.${index}.serIds`, value.map((s) => s.serId), { shouldDirty: true })}
      noOptionsText="El lote no tiene seriales en existencia"
      renderInput={(params) => <TextField {...params} label={label} helperText={`${chosen.length} de ${max}`} />}
      fullWidth
    />
  );
}

SerialsCell.propTypes = { index: PropTypes.number.isRequired, label: PropTypes.string.isRequired };

function PercentCell({ index, name, label, lotsByProduct }) {
  const cost = useLotCost(index, lotsByProduct);
  return (
    <ProfitPercentField
      name={name}
      label={label}
      priceName={`lines.${index}.unitPrice`}
      driverName={`lines.${index}.priceDriver`}
      cost={cost}
      fillOnMount
    />
  );
}

PercentCell.propTypes = { index: PropTypes.number.isRequired, name: PropTypes.string.isRequired, label: PropTypes.string.isRequired, lotsByProduct: PropTypes.object.isRequired };

function PriceCell({ index, name, label, lotsByProduct }) {
  const cost = useLotCost(index, lotsByProduct);
  return (
    <SalePriceField
      name={name}
      label={label}
      percentName={`lines.${index}.profitPercent`}
      driverName={`lines.${index}.priceDriver`}
      cost={cost}
      rules={{ required: 'Requerido.' }}
    />
  );
}

PriceCell.propTypes = { index: PropTypes.number.isRequired, name: PropTypes.string.isRequired, label: PropTypes.string.isRequired, lotsByProduct: PropTypes.object.isRequired };

/**
 * Casilla que pasa el precio de la línea al producto al despachar. Sin marcar, el precio es solo de esta
 * venta. En la tabla el texto va en el encabezado; en el teléfono, junto a la casilla.
 */
function UpdatePriceCell({ name }) {
  return (
    <Controller
      name={name}
      render={({ field }) => (
        <FormControlLabel
          sx={{ m: 0, ml: { xs: -1, md: 0 } }}
          control={
            <Checkbox
              size="small"
              checked={Boolean(field.value)}
              onChange={(e) => field.onChange(e.target.checked)}
              slotProps={{ input: { 'aria-label': 'Actualizar el precio del producto' } }}
            />
          }
          label={
            <Box component="span" sx={{ display: { md: 'none' } }}>
              Actualizar el precio del producto
            </Box>
          }
        />
      )}
    />
  );
}

UpdatePriceCell.propTypes = { name: PropTypes.string.isRequired };

export default function SaleLines({ fieldArray, amounts, lotsByProduct, highlight, stockOf, onQuantityBlur, canEditPrice = false }) {
  const lineAmounts = (index) => amounts?.lines?.[index];
  const productCell = (index) => <ProductCell index={index} amounts={lineAmounts(index)} canEditPrice={canEditPrice} lotsByProduct={lotsByProduct} />;
  const columns = [
    {
      name: 'product',
      label: 'Producto',
      width: 'minmax(0, 1.6fr)',
      hideOnMobile: true,
      render: ({ index }) => productCell(index)
    },
    {
      name: 'lotId',
      label: 'Lote',
      width: 'minmax(0, 1.2fr)',
      xs: 12,
      render: ({ index, label }) => <LotCell index={index} label={label} lots={lotsByProduct[fieldArray.fields[index]?.prdId] ?? []} onLotChange={onQuantityBlur} />
    },
    {
      name: 'quantity',
      label: 'Cant.',
      width: '64px',
      xs: 4,
      render: (props) => <QuantityCell {...props} stockOf={stockOf} onQuantityBlur={onQuantityBlur} />
    },
    ...(canEditPrice
      ? [
          {
            name: 'profitPercent',
            label: '% ganancia',
            width: '84px',
            xs: 4,
            render: (props) => <PercentCell {...props} lotsByProduct={lotsByProduct} />
          }
        ]
      : []),
    {
      name: 'unitPrice',
      label: 'Precio unitario',
      width: 'minmax(0, 0.9fr)',
      xs: 8,
      render: (props) =>
        canEditPrice ? (
          <PriceCell {...props} lotsByProduct={lotsByProduct} />
        ) : (
          <MoneyField name={props.name} label={props.label} size="small" rules={{ required: 'Requerido.' }} />
        )
    },
    ...(canEditPrice
      ? [{ name: 'updateProductPrice', label: 'Actualizar producto', width: '76px', xs: 12, align: 'center', render: ({ name }) => <UpdatePriceCell name={name} /> }]
      : []),
    // Solo si alguna línea es de un equipo con serial: así una venta de medicamentos no lleva la columna vacía.
    ...(fieldArray.fields.some((f) => f.usesSerial)
      ? [{ name: 'serIds', label: 'Seriales (opcional)', width: 'minmax(0, 1.2fr)', xs: 12, render: ({ index, label }) => <SerialsCell index={index} label={label} /> }]
      : [])
  ];

  return (
    <EditableList
      name="lines"
      title={fieldArray.fields.length > 0 ? `Productos (${fieldArray.fields.length})` : 'Productos'}
      columns={columns}
      fieldArray={fieldArray}
      keyName="fieldId"
      rowLabel={(field) => `${field.code} · ${field.name}`}
      renderRowTitle={({ index }) => productCell(index)}
      dense
      isHighlighted={(field) => field.key === highlight}
      emptyText="Lee el código de un producto o búscalo para agregarlo. Se propone el lote que vence primero."
    />
  );
}

SaleLines.propTypes = {
  fieldArray: PropTypes.shape({ fields: PropTypes.array.isRequired, remove: PropTypes.func.isRequired }).isRequired,
  amounts: PropTypes.shape({ lines: PropTypes.array }),
  lotsByProduct: PropTypes.object.isRequired,
  highlight: PropTypes.string,
  stockOf: PropTypes.func.isRequired,
  onQuantityBlur: PropTypes.func.isRequired,
  canEditPrice: PropTypes.bool
};
