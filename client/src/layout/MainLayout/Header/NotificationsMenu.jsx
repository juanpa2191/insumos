// Campana de notificaciones (SPEC_NOTIFICACIONES, "Campana"; DESGLOSE_NOTIFICACIONES_ETAPA_D, ficha D6).
// Insignia con las no leídas; al tocarla, las últimas 20 (en el teléfono, a pantalla completa). Una nueva
// llega por Socket.IO: sube la insignia y sale un aviso breve. Al reconectar o volver a la pestaña se pide
// el conteo otra vez (un evento pudo perderse).
// Etapa F: interruptor de avisos push en el panel; al tocar un aviso push con la app abierta, el service worker
// manda PUSH_OPEN_MESSAGE y aquí se marca leída y se navega, como un clic en la campana.
import PropTypes from 'prop-types';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AppBar,
  Badge,
  Box,
  Button,
  CircularProgress,
  Dialog,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  Popover,
  Stack,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery
} from '@mui/material';
import NotificationsIcon from '@mui/icons-material/Notifications';
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import CloseIcon from '@mui/icons-material/Close';
import EventBusyIcon from '@mui/icons-material/EventBusy';
import HourglassBottomIcon from '@mui/icons-material/HourglassBottom';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import UnsubscribeIcon from '@mui/icons-material/Unsubscribe';
import { getUnreadCountAPI, paginationNotificationsAPI, readAllNotificationsAPI, readNotificationAPI } from 'api/requests/notificationsApi';
import { useSocket } from 'contexts/SocketContext';
import useAuth from 'hooks/useAuth';
import { PUSH_OPEN_MESSAGE, resumePush } from 'services/PushService';
import PushToggle from './PushToggle';
import { apiErrorMessage, showError, showInfo } from 'services/ToastService';
import { fDateTime, fTimeAgo } from 'utils/formatDate';

const PANEL_SIZE = 20;
const NEW_EVENT = 'notification:new';

const TYPE_ICONS = {
  LOT_EXPIRING: { Icon: HourglassBottomIcon, color: 'warning.main' },
  LOT_EXPIRED: { Icon: EventBusyIcon, color: 'error.main' },
  LOW_STOCK: { Icon: TrendingDownIcon, color: 'warning.main' },
  EMAIL_FAILED: { Icon: UnsubscribeIcon, color: 'error.main' },
  INVOICE_RECEIVED: { Icon: ReceiptLongIcon, color: 'primary.main' },
  INVOICE_MAIL_FAILED: { Icon: UnsubscribeIcon, color: 'error.main' }
};

function NotificationItem({ item, onOpen }) {
  const { Icon, color } = TYPE_ICONS[item.type] ?? { Icon: NotificationsIcon, color: 'primary.main' };
  const unread = !item.readAt;
  return (
    <ListItemButton onClick={() => onOpen(item)} alignItems="flex-start" sx={{ gap: 1, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
      <ListItemIcon sx={{ minWidth: 32, mt: 0.25, color }}>
        <Icon fontSize="small" />
      </ListItemIcon>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: unread ? 700 : 500 }}>
          {item.title}
        </Typography>
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere', whiteSpace: 'pre-line' }}
        >
          {item.body}
        </Typography>
        <Typography variant="caption" color="text.secondary" title={fDateTime(item.createdAt)}>
          {fTimeAgo(item.createdAt)}
        </Typography>
      </Box>
      {unread && (
        <Box aria-label="Sin leer" sx={{ width: 8, height: 8, mt: 1, borderRadius: '50%', bgcolor: 'primary.main', flexShrink: 0 }} />
      )}
    </ListItemButton>
  );
}

NotificationItem.propTypes = {
  item: PropTypes.shape({
    ntfId: PropTypes.number.isRequired,
    type: PropTypes.string,
    title: PropTypes.string,
    body: PropTypes.string,
    link: PropTypes.string,
    readAt: PropTypes.string,
    createdAt: PropTypes.string
  }).isRequired,
  onOpen: PropTypes.func.isRequired
};

export default function NotificationsMenu() {
  const socket = useSocket();
  const { user } = useAuth();
  const navigate = useNavigate();
  const isPhone = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const [count, setCount] = useState(0);
  const [anchor, setAnchor] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const open = Boolean(anchor);

  const loadCount = useCallback(() => {
    getUnreadCountAPI()
      .then(({ data }) => setCount(data.count))
      .catch(() => {}); // la insignia no es crítica: se vuelve a pedir al reconectar o al volver a la pestaña
  }, []);

  useEffect(() => {
    loadCount();
    const onVisible = () => document.visibilityState === 'visible' && loadCount();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadCount]);

  useEffect(() => {
    if (!socket) return undefined;
    const onNew = (notification) => {
      setCount((value) => value + 1);
      setItems((list) => [notification, ...list.filter((item) => item.ntfId !== notification.ntfId)].slice(0, PANEL_SIZE));
      showInfo(notification.title);
    };
    socket.on(NEW_EVENT, onNew);
    socket.on('connect', loadCount);
    return () => {
      socket.off(NEW_EVENT, onNew);
      socket.off('connect', loadCount);
    };
  }, [socket, loadCount]);

  // Push: la suscripción de este navegador pasa a la sesión actual (o se anula si era de otro usuario).
  useEffect(() => {
    if (user?.useId) resumePush(user.useId);
  }, [user?.useId]);

  const markReadLocally = useCallback(
    (ntfId) => {
      const now = new Date().toISOString();
      setItems((list) => list.map((row) => (row.ntfId === ntfId && !row.readAt ? { ...row, readAt: now } : row)));
      loadCount();
    },
    [loadCount]
  );

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined;
    const onMessage = (event) => {
      if (event.data?.type !== PUSH_OPEN_MESSAGE) return;
      const { ntfId, link } = event.data;
      if (Number.isInteger(ntfId)) {
        readNotificationAPI(ntfId)
          .then(() => markReadLocally(ntfId))
          .catch(() => {}); // si falla, la notificación sigue sin leer en la campana
      }
      if (typeof link === 'string' && link.startsWith('/') && !link.startsWith('//')) navigate(link);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [markReadLocally, navigate]);

  const handleOpen = async (event) => {
    setAnchor(event.currentTarget);
    setLoading(true);
    try {
      const { data } = await paginationNotificationsAPI({ first: 0, rows: PANEL_SIZE });
      setItems(data.results);
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudieron cargar las notificaciones.'));
    } finally {
      setLoading(false);
    }
  };

  const close = () => setAnchor(null);

  const openItem = async (item) => {
    close();
    if (!item.readAt) {
      setItems((list) => list.map((row) => (row.ntfId === item.ntfId ? { ...row, readAt: new Date().toISOString() } : row)));
      setCount((value) => Math.max(value - 1, 0));
      readNotificationAPI(item.ntfId).catch((err) => showError(apiErrorMessage(err, 'No se pudo marcar la notificación.')));
    }
    if (item.link) navigate(item.link);
  };

  const readAll = async () => {
    try {
      await readAllNotificationsAPI();
      const now = new Date().toISOString();
      setItems((list) => list.map((row) => (row.readAt ? row : { ...row, readAt: now })));
      setCount(0);
    } catch (err) {
      showError(apiErrorMessage(err, 'No se pudieron marcar las notificaciones.'));
    }
  };

  const label = count ? `Notificaciones, ${count} sin leer` : 'Notificaciones';

  const header = (
    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', px: 2, py: 1, gap: 1 }}>
      <Typography variant="h5" component="h2" sx={{ flex: 1 }}>
        Notificaciones
      </Typography>
      <Button size="small" onClick={readAll} disabled={count === 0}>
        Marcar todas como leídas
      </Button>
    </Stack>
  );

  let body = (
    <List disablePadding>
      {items.map((item) => (
        <NotificationItem key={item.ntfId} item={item} onOpen={openItem} />
      ))}
    </List>
  );
  if (loading) {
    body = (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
        <CircularProgress size={28} />
      </Box>
    );
  } else if (items.length === 0) {
    body = (
      <Stack sx={{ alignItems: 'center', py: 5, px: 2, color: 'text.secondary', gap: 1 }}>
        <NotificationsNoneIcon fontSize="large" />
        <Typography variant="body2">No tienes notificaciones.</Typography>
      </Stack>
    );
  }

  return (
    <>
      <Tooltip title="Notificaciones">
        <IconButton color="inherit" onClick={handleOpen} aria-label={label} aria-haspopup="dialog">
          <Badge badgeContent={count} max={99} color="error">
            <NotificationsIcon />
          </Badge>
        </IconButton>
      </Tooltip>
      {isPhone ? (
        <Dialog fullScreen open={open} onClose={close} aria-labelledby="notifications-title">
          <AppBar position="sticky" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: 'divider' }}>
            <Toolbar sx={{ gap: 1 }}>
              <Typography id="notifications-title" variant="h5" component="h2" sx={{ flex: 1 }}>
                Notificaciones
              </Typography>
              <IconButton edge="end" onClick={close} aria-label="Cerrar">
                <CloseIcon />
              </IconButton>
            </Toolbar>
          </AppBar>
          <PushToggle />
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', px: 1, py: 0.5 }}>
            <Button size="small" onClick={readAll} disabled={count === 0}>
              Marcar todas como leídas
            </Button>
          </Box>
          {body}
        </Dialog>
      ) : (
        <Popover
          open={open}
          anchorEl={anchor}
          onClose={close}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          slotProps={{ paper: { sx: { width: 380, maxHeight: 520, display: 'flex', flexDirection: 'column' } } }}
        >
          {header}
          <Box sx={{ borderTop: 1, borderColor: 'divider' }}>
            <PushToggle />
          </Box>
          <Box sx={{ overflowY: 'auto' }}>{body}</Box>
        </Popover>
      )}
    </>
  );
}
