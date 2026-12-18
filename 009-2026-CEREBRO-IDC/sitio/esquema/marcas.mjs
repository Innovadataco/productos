// Marcas de los títulos de la BANDEJA que leen la página y el recolector (una sola copia).
// Portable: sin node:, sin estado de módulo. La clase de espacios está escrita a mano porque el
// contrato de portabilidad no admite las clases abreviadas de las expresiones regulares.

/** Un espacio en el sentido de la clase abreviada: la propiedad Unicode de espacio sin NEL (x85) y con el BOM. */
const ESPACIO = '(?:(?!\\x85)\\p{White_Space}|\\ufeff)';

/** La marca `· DECIDE` seguida de una palabra en mayúsculas (cualquiera). */
export const MARCA_DECIDE = new RegExp(`·${ESPACIO}*DECIDE${ESPACIO}+\\p{Lu}+(?!\\p{L})`, 'u');
