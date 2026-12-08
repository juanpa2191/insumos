// Detalle de un nivel del tablero (SPEC_TABLERO, decisión 22): un diálogo con título y subtítulo, a
// pantalla completa en el teléfono. Lo abre la tarjeta con su estado (no va en la URL).
import PropTypes from 'prop-types';
import { Dialog, DialogContent, DialogTitle, IconButton, Typography, useMediaQuery } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';

export default function ListDialog({ open, title, subtitle, onClose, children }) {
  const fullScreen = useMediaQuery((theme) => theme.breakpoints.down('md'));
  return (
    <Dialog open={open} onClose={onClose} fullScreen={fullScreen} maxWidth="md" fullWidth aria-labelledby="dashboard-list-title">
      <DialogTitle id="dashboard-list-title" sx={{ pr: 7 }}>
        {title}
        {subtitle && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>
            {subtitle}
          </Typography>
        )}
        <IconButton aria-label="Cerrar" onClick={onClose} sx={{ position: 'absolute', right: 12, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>{open && children}</DialogContent>
    </Dialog>
  );
}

ListDialog.propTypes = { open: PropTypes.bool.isRequired, title: PropTypes.string.isRequired, subtitle: PropTypes.string, onClose: PropTypes.func.isRequired, children: PropTypes.node };
