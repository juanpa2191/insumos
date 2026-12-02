// Líneas de la compra como tabla editable (EditableList): una fila por producto con cantidad, costo,
// IVA, lote y vencimiento; los seriales, debajo de la fila. En el teléfono, una tarjeta por línea.
// Lote, vencimiento y seriales solo si el producto los maneja. El total de la línea lo calcula el
// servidor (DEC-024). Bajo el producto, su precio de venta actual frente al costo y, con el permiso
// admin.products.editPrice, dos columnas más en la misma fila: % de ganancia y precio nuevo, enlazadas, que
// pasan al producto al confirmar la compra (SPEC_PRECIO_GANANCIA). Todo en una fila (lista compacta).
import PropTypes from 'prop-types';
import { useState } from 'react';
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { Autocomplete, Chip, Stack, TextField, Typography } from '@mui/material';
import DateField from 'ui-component/forms/DateField';
import EditableList from 'ui-component/forms/EditableList';
import MoneyField from 'ui-component/forms/MoneyField';
import PercentField from 'ui-component/forms/PercentField';
import { fDateOnly } from 'utils/formatDate';
import { fMoneyText } from 'utils/formatMoney';
import { fMoneyText as fMoneyInput, fPercentText as fPercentInput } from 'utils/formatNumber';
import useMarkupOf from 'hooks/useMarkupOf';
import { ProfitPercentField, SalePriceField } from 'views/admin/products/components/SalePriceInputs';

const QUANTITY = /^[1-9]\d{0,6}$/;
const lotLabel = (lot) => (typeof lot === 'string' ? lot : lot.lotNumber);

/** Valor de un campo de la línea, que se vuelve a dibujar cuando cambia. */
const useLine = (index, key) => useWatch({ name: `lines.${index}.${key}` });

function NotApplicable({ text }) {
  return (
    <Typography variant="body2" color="text.disabled" sx={{ pt: { md: 1 } }} aria-label={text}>
      —
    </Typography>
  );
}

NotApplicable.propTypes = { text: PropTypes.string.isRequired };

/**
 * Producto de la línea, su total y su precio de venta actual (en la tabla; en el teléfono va en el título
 * de la tarjeta). Con el permiso, el % actual frente a este costo se ve dentro de la caja de % ganancia.
 */
function ProductCell({ index, amounts }) {
  const code = useLine(index, 'code');
  const name = useLine(index, 'name');
  const currentSalePrice = useLine(index, 'currentSalePrice');
  return (
    <Stack sx={{ pt: { md: 0.25 } }}>
      <Typography variant="subtitle2" sx={{ overflowWrap: 'anywhere', fontSize: { md: '0.8125rem' }, lineHeight: 1.3 }}>
        {code} · {name}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.3 }}>
        Total {amounts ? fMoneyText(amounts.total) : '—'}
        {amounts && amounts.vat !== '0.00' && ` · IVA ${fMoneyText(amounts.vat)}`}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.3 }}>
        Venta actual {fMoneyText(currentSalePrice)}
      </Typography>
    </Stack>
  );
}

ProductCell.propTypes = {
  index: PropTypes.number.isRequired,
  amounts: PropTypes.shape({ vat: PropTypes.string, total: PropTypes.string })
};

function QuantityCell({ name, label }) {
  return (
    <Controller
      name={name}
      rules={{ required: 'Requerida.', pattern: { value: QUANTITY, message: 'Entero > 0.' } }}
      render={({ field, fieldState }) => (
        <TextField
          {...field}
          value={field.value ?? ''}
          fullWidth
          size="small"
          label={label}
          required
          error={Boolean(fieldState.error)}
          helperText={fieldState.error?.message}
          slotProps={{ htmlInput: { inputMode: 'numeric' } }}
        />
      )}
    />
  );
}

QuantityCell.propTypes = { name: PropTypes.string.isRequired, label: PropTypes.string.isRequired };

/**
 * Lote con los ya recibidos del producto como sugerencias (SPEC_COMPRAS, "Lote propuesto"): se puede
 * elegir uno, que trae su vencimiento, o escribir uno nuevo.
 */
function LotCell({ index, label, lots }) {
  const { setValue } = useFormContext();
  const tracksLot = useLine(index, 'tracksLot');
  const tracksExpiry = useLine(index, 'tracksExpiry');
  if (!tracksLot) return <NotApplicable text="No maneja lote" />;
  return (
    <Controller
      name={`lines.${index}.lotNumber`}
      rules={{ maxLength: { value: 40, message: 'Máximo 40.' } }}
      render={({ field: f, fieldState }) => (
        <Autocomplete
          freeSolo
          disableClearable
          options={lots}
          getOptionLabel={lotLabel}
          filterOptions={(options, { inputValue }) =>
            options.filter((o) => o.lotNumber.toUpperCase().includes(inputValue.trim().toUpperCase()))
          }
          inputValue={f.value ?? ''}
          onInputChange={(_, value, reason) => reason !== 'reset' && f.onChange(value)}
          onChange={(_, value) => {
            if (!value || typeof value === 'string') return;
            f.onChange(value.lotNumber);
            if (tracksExpiry && value.expiryDate) setValue(`lines.${index}.expiryDate`, value.expiryDate, { shouldDirty: true });
          }}
          slotProps={{ popper: { sx: { minWidth: 260 } } }}
          renderOption={({ key, ...props }, lot) => (
            <li key={key} {...props}>
              <Stack>
                <Typography variant="body2">{lot.lotNumber}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {[lot.expiryDate && `Vence ${fDateOnly(lot.expiryDate)}`, `${lot.stock} en existencia`].filter(Boolean).join(' · ')}
                </Typography>
              </Stack>
            </li>
          )}
          renderInput={(params) => (
            <TextField
              {...params}
              inputRef={f.ref}
              onBlur={f.onBlur}
              size="small"
              label={label}
              error={Boolean(fieldState.error)}
              helperText={fieldState.error?.message ?? (f.value ? undefined : 'Requerido para confirmar.')}
            />
          )}
        />
      )}
    />
  );
}

LotCell.propTypes = {
  index: PropTypes.number.isRequired,
  label: PropTypes.string.isRequired,
  lots: PropTypes.arrayOf(PropTypes.shape({ lotNumber: PropTypes.string, expiryDate: PropTypes.string, stock: PropTypes.number }))
    .isRequired
};

function ExpiryCell({ index, name, label }) {
  const tracksExpiry = useLine(index, 'tracksExpiry');
  const expiryDate = useLine(index, 'expiryDate');
  if (!tracksExpiry) return <NotApplicable text="No maneja vencimiento" />;
  // Puede estar vencida: se avisa en existencias, no se bloquea (SPEC_COMPRAS).
  return (
    <DateField name={name} label={label} size="small" clearable={false} helperText={expiryDate ? undefined : 'Requerido para confirmar.'} />
  );
}

ExpiryCell.propTypes = { index: PropTypes.number.isRequired, name: PropTypes.string.isRequired, label: PropTypes.string.isRequired };

/** Seriales de la línea, debajo de la fila; solo si el producto los usa. */
function SerialsRow({ index }) {
  const { setValue, getValues } = useFormContext();
  const usesSerial = useLine(index, 'usesSerial');
  const serials = useLine(index, 'serials') ?? [];
  const quantity = useLine(index, 'quantity');
  const [serial, setSerial] = useState('');
  if (!usesSerial) return null;

  const addSerial = () => {
    const text = serial.trim().toUpperCase();
    setSerial('');
    if (!text || serials.includes(text)) return;
    const next = [...serials, text];
    setValue(`lines.${index}.serials`, next, { shouldDirty: true });
    if (Number.parseInt(getValues(`lines.${index}.quantity`), 10) < next.length) setValue(`lines.${index}.quantity`, String(next.length));
  };

  return (
    <Stack direction={{ xs: 'column', md: 'row' }} sx={{ gap: 1, alignItems: { md: 'center' } }}>
      <TextField
        size="small"
        label="Agregar serial (opcional)"
        placeholder="Serial (opcional)"
        value={serial}
        onChange={(e) => setSerial(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            addSerial();
          }
        }}
        onBlur={addSerial}
        helperText={`${serials.length} de ${quantity || 0} con serial. Enter para agregar.`}
        // En la tabla la etiqueta queda oculta (EditableList): el texto de ayuda se ve como placeholder.
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ width: { xs: '100%', md: 320 } }}
      />
      {serials.length > 0 && (
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
          {serials.map((s) => (
            <Chip
              key={s}
              size="small"
              label={s}
              onDelete={() =>
                setValue(
                  `lines.${index}.serials`,
                  serials.filter((x) => x !== s),
                  { shouldDirty: true }
                )
              }
            />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

SerialsRow.propTypes = { index: PropTypes.number.isRequired };

/**
 * % de ganancia nuevo, enlazado con el precio nuevo (con el permiso). Vacío, muestra en gris el % que da
 * el precio actual sobre este costo (en rojo si queda por debajo); lo que se escribe lo reemplaza.
 */
function NewPercentCell({ index, name, label }) {
  const unitCost = useLine(index, 'unitCost');
  const currentSalePrice = useLine(index, 'currentSalePrice');
  const markup = useMarkupOf(unitCost, currentSalePrice, true);
  const below = typeof markup === 'string' && markup.startsWith('-');
  return (
    <ProfitPercentField
      name={name}
      label={label}
      priceName={`lines.${index}.newSalePrice`}
      driverName={`lines.${index}.priceDriver`}
      cost={unitCost}
      placeholder={markup ? fPercentInput(markup).replace(' %', '') : undefined}
      sx={below ? { '& input::placeholder': { color: 'error.main', opacity: 0.9 } } : undefined}
    />
  );
}

NewPercentCell.propTypes = { index: PropTypes.number.isRequired, name: PropTypes.string.isRequired, label: PropTypes.string.isRequired };

/** Precio de venta nuevo: vacío no cambia el del producto (muestra en gris el actual); pasa al confirmar la compra. */
function NewPriceCell({ index, name, label }) {
  const unitCost = useLine(index, 'unitCost');
  const currentSalePrice = useLine(index, 'currentSalePrice');
  return (
    <SalePriceField
      name={name}
      percentName={`lines.${index}.newProfitPercent`}
      driverName={`lines.${index}.priceDriver`}
      cost={unitCost}
      label={label}
      placeholder={fMoneyInput(currentSalePrice, { symbol: false }) || 'Sin cambio'}
    />
  );
}

NewPriceCell.propTypes = { index: PropTypes.number.isRequired, name: PropTypes.string.isRequired, label: PropTypes.string.isRequired };

export default function PurchaseLines({ fieldArray, amounts, lotsByProduct, highlight, canEditPrice = false }) {
  const lineAmounts = (index) => amounts?.lines?.[index];
  const columns = [
    {
      name: 'product',
      label: 'Producto',
      width: 'minmax(0, 1.6fr)',
      hideOnMobile: true,
      render: ({ index }) => <ProductCell index={index} amounts={lineAmounts(index)} />
    },
    { name: 'quantity', label: 'Cant.', width: '60px', xs: 4, render: (props) => <QuantityCell {...props} /> },
    {
      name: 'unitCost',
      label: 'Costo sin IVA',
      width: 'minmax(0, 1fr)',
      xs: 8,
      render: ({ name, label }) => <MoneyField name={name} label={label} size="small" rules={{ required: 'Requerido.' }} />
    },
    {
      name: 'vatRate',
      label: 'IVA',
      width: '64px',
      xs: 4,
      render: ({ name, label }) => <PercentField name={name} label={label} size="small" />
    },
    {
      name: 'lotNumber',
      label: 'Lote',
      width: 'minmax(0, 1fr)',
      xs: 8,
      render: ({ index, label }) => <LotCell index={index} label={label} lots={lotsByProduct[fieldArray.fields[index]?.prdId] ?? []} />
    },
    { name: 'expiryDate', label: 'Vencimiento', width: '136px', xs: 12, render: (props) => <ExpiryCell {...props} /> },
    ...(canEditPrice
      ? [
          {
            name: 'newProfitPercent',
            label: '% ganancia',
            width: '76px',
            xs: 4,
            render: (props) => <NewPercentCell {...props} />
          },
          {
            name: 'newSalePrice',
            label: 'Precio venta nuevo',
            width: 'minmax(0, 1fr)',
            xs: 8,
            render: ({ index, name, label }) => <NewPriceCell index={index} name={name} label={label} />
          }
        ]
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
      renderRowTitle={({ index }) => <ProductCell index={index} amounts={lineAmounts(index)} />}
      renderDetail={({ index }) => <SerialsRow index={index} />}
      dense
      isHighlighted={(field) => field.key === highlight}
      emptyText="Lee el código de un producto o búscalo para agregarlo."
    />
  );
}

PurchaseLines.propTypes = {
  fieldArray: PropTypes.shape({ fields: PropTypes.array.isRequired, remove: PropTypes.func.isRequired }).isRequired,
  amounts: PropTypes.shape({ lines: PropTypes.array }),
  lotsByProduct: PropTypes.object.isRequired,
  highlight: PropTypes.string,
  canEditPrice: PropTypes.bool
};
