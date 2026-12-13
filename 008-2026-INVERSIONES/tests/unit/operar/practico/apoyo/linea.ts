// El candado de la línea que no se cruza para el resultado práctico, además de `prohibidasEn`: el imperativo, el juicio y el FUTURO y el condicional
// de ganar, perder, subir y bajar (suenan a predicción). Con lookarounds de letras, no `\b`: «ganará» termina en una letra con tilde. No es una prueba.
export const LINEA = /(?<![\p{L}\p{N}])(va a|van a|suba|suban|baje|bajen|peor|mejor|riesgos[oa]|conviene|debe(r[ií]a)?|perder[áa]|perder[ií]a|ganar[áa]|ganar[ií]a|subir[áa]|bajar[áa])(?![\p{L}\p{N}])/iu;

/** La única excepción: «Si X cae como en su mayor caída registrada, usted perdería N %» (un hecho de la historia aplicado a hoy). */
export const CAIDA_CONDICIONAL = /^Si «[^»]+» cae como en su mayor caída registrada, usted perdería /;

/** Un texto es hallazgo si cae en el candado y no es la frase condicional de la caída. */
export const esHallazgoDeLinea = (t: string): boolean => LINEA.test(t) && !CAIDA_CONDICIONAL.test(t);
