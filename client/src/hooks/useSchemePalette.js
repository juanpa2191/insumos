// Paleta del esquema de color activo (DESIGN_SYSTEM, "Modo oscuro"). theme.palette es siempre la
// clara; un color que se lee fuera del CSS (gráficos, contraste calculado) se toma de aquí.
import { useColorScheme } from '@mui/material/styles';
import { darkPalette, lightPalette } from 'themes/palette';

export default function useSchemePalette() {
  const { mode, systemMode } = useColorScheme();
  const isDark = (mode === 'system' ? systemMode : mode) === 'dark';
  return { mode: isDark ? 'dark' : 'light', ...(isDark ? darkPalette : lightPalette) };
}
