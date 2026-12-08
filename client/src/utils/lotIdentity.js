// Texto de la marca, el laboratorio y el registro sanitario de un lote (DESGLOSE_LOTE_MARCA_REGISTRO):
// "MARCA · LABORATORIO · INVIMA 2021DM-0023559", sin los que falten.
export const identityText = (source) =>
  [source?.brandName, source?.laboratoryName, source?.sanitaryRegistration].filter(Boolean).join(' · ');
