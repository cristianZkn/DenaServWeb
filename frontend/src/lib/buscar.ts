/** Texto comparable en las búsquedas: sin tildes, diéresis ni mayúsculas («González» → «gonzalez»; «ñ» → «n»). */
export const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** true si `texto` contiene la búsqueda `q` (ya normalizada con `normalizar`); una búsqueda vacía acepta todo. */
export const contiene = (texto: string, q: string) => !q || normalizar(texto).includes(q);
