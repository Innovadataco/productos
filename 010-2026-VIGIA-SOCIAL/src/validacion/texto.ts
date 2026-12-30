/**
 * Caracteres que no van en un texto que se muestra o se registra: de control, separadores de línea y controles de
 * dirección del texto (hacen que se lea distinto de como es). El CHECK de `cliente.nombre` repite la lista en la base.
 */
export const CARACTER_NO_ADMITIDO = /[\p{Cc}\u200E\u200F\u2028-\u202E\u2066-\u2069]/u;
