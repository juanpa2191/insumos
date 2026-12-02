// Vencimiento de un lote con su aviso de color.
import PropTypes from 'prop-types';
import { Chip } from '@mui/material';
import { fDateOnly } from 'utils/formatDate';
import { EXPIRY_COLORS } from '../stockOptions';

export default function ExpiryChip({ state, name, date }) {
  const label = date ? fDateOnly(date) : name;
  return <Chip size="small" color={EXPIRY_COLORS[state] ?? 'default'} variant={state === 'OK' ? 'outlined' : 'filled'} label={label} title={name} />;
}

ExpiryChip.propTypes = { state: PropTypes.string.isRequired, name: PropTypes.string.isRequired, date: PropTypes.string };
