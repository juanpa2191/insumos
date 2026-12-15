// Fotos que se mandan al servidor (factura de compra, soporte de un pago): se reducen en el teléfono para
// que suban rápido.

/** La foto reducida a `maxSide` px por el lado mayor, en JPEG, ya derecha según su orientación. */
export const shrinkPhoto = async (file, maxSide, quality = 0.9) => {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob) return blob;
  } catch {
    // Sin soporte para reducirla: se manda como está, si cabe.
  }
  return file;
};
