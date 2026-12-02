// Presentación de códigos de barras y aviso al leer (SPEC_COMPRAS, "Lector"). La interpretación del
// código (GTIN, GS1, lote, vencimiento) la hace el servidor: aquí solo se muestra y se avisa.

/** GTIN-14 → como está impreso en la caja: EAN-8, UPC-A (12) o EAN-13, sin los ceros de relleno. */
export const displayBarcode = (code) => {
  const text = code ?? '';
  if (!/^\d{14}$/.test(text)) return text;
  if (text.startsWith('000000')) return text.slice(6);
  if (text.startsWith('00')) return text.slice(2);
  if (text.startsWith('0')) return text.slice(1);
  return text;
};

let audio = null;

/** Tono corto y vibración: agudo si se leyó bien, grave si no. Para leer sin mirar la pantalla. */
export const scanFeedback = (ok) => {
  try {
    navigator.vibrate?.(ok ? 60 : [80, 60, 80]);
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    audio = audio ?? new Context();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = ok ? 1200 : 300;
    gain.gain.value = 0.08;
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + (ok ? 0.08 : 0.25));
  } catch {
    // Sin audio o sin vibración el lector sigue funcionando.
  }
};
