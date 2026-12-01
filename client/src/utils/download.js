// Descarga de archivos generados en el servidor (reportes, DEC-027). La petición pasa por httpCliente
// con responseType 'blob' para conservar la renovación de sesión; aquí se guarda el archivo y se lee el
// mensaje de error, que en una respuesta blob llega como JSON dentro del blob.

const fileNameFrom = (headers, fallback) => {
  const match = /filename="?([^";]+)"?/i.exec(headers?.['content-disposition'] ?? '');
  return match ? match[1] : fallback;
};

/** Guarda la respuesta de axios (blob) como archivo con el nombre que envía el servidor. */
export const saveBlobResponse = (response, fallbackName) => {
  const url = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileNameFrom(response.headers, fallbackName);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** Mensaje de un error de una petición blob (422 "afina los filtros", 403…). */
export const blobErrorMessage = async (err, fallback) => {
  const data = err?.response?.data;
  if (data instanceof Blob) {
    try {
      return JSON.parse(await data.text()).message || fallback;
    } catch {
      return fallback;
    }
  }
  return data?.message || fallback;
};
