/**
 * Caracteres que no van en un texto que se muestra o se registra: de control, separadores de línea y controles de
 * dirección del texto (hacen que se lea distinto de como es). Los puntos de código se definen solo aquí; los CHECK de
 * la base los repiten y `tests/integracion/restricciones.test.ts` exige que coincidan.
 */
/** Los que no son de control, escritos como los entiende una clase de caracteres de JavaScript y de PostgreSQL. */
const MARCAS_DE_DIRECCION = String.raw`\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069`;

export const CARACTER_NO_ADMITIDO = new RegExp(`[\\p{Cc}${MARCAS_DE_DIRECCION}]`, "u");

/** La misma lista para un CHECK: PostgreSQL no tiene `\p{Cc}` y un texto suyo no admite el carácter nulo. */
export const CLASE_SQL_NO_ADMITIDA = `[${String.raw`\x01-\x1f\x7f-\x9f`}${MARCAS_DE_DIRECCION}]`;

export const LARGO_MAXIMO_CORREO = 254;
