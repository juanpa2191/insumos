// Estado de la compra como chip, con el color del estado.
import PropTypes from 'prop-types';
import { Chip } from '@mui/material';
import { STATE_COLORS } from '../purchaseOptions';

export default function PurchaseStateChip({ state, name }) {
  return (
    <Chip size="small" color={STATE_COLORS[state] ?? 'default'} label={name} variant={state === 'CANCELLED' ? 'outlined' : 'filled'} />
  );
}

PurchaseStateChip.propTypes = { state: PropTypes.string.isRequired, name: PropTypes.string.isRequired };
