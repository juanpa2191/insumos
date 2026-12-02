// Calendarios en español para toda la aplicación (DateField, DateRangeField, DateTimeField): días,
// meses, textos de los botones y formato dd/mm/aaaa. Envuelve la app una sola vez, en App.jsx.
import PropTypes from 'prop-types';
import { es } from 'date-fns/locale';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { esES } from '@mui/x-date-pickers/locales';

const LOCALE_TEXT = esES.components.MuiLocalizationProvider.defaultProps.localeText;

export default function DateLocalization({ children }) {
  return (
    <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={es} localeText={LOCALE_TEXT}>
      {children}
    </LocalizationProvider>
  );
}

DateLocalization.propTypes = { children: PropTypes.node };
