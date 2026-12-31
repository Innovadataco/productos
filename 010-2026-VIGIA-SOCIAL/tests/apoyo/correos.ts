/**
 * Casos de correo compartidos entre la prueba de `normalizarCorreo` y la de paridad con el CHECK de la base. `ts` es lo
 * que devuelve la función (null: lo rechaza); `base`, si la base admite el texto CRUDO, sin pasar por la función.
 * Difieren cuando TS limpia antes de validar (mayúsculas y espacios en los extremos). La prueba de la base debe pasar
 * el texto como parámetro: hay comillas y un carácter nulo.
 */
import { LARGO_MAXIMO_CORREO } from "@/validacion/texto";

export interface CasoDeCorreo {
  readonly caso: string;
  readonly texto: string;
  readonly ts: string | null;
  readonly base: boolean;
}

const DOMINIO = "@ejemplo.example";

/** Un correo válido, en minúsculas, de exactamente `largo` caracteres. */
const deLargo = (largo: number): string => `${"a".repeat(largo - DOMINIO.length)}${DOMINIO}`;

/** Ya limpio: los dos lados lo admiten tal cual. */
const igual = (caso: string, texto: string): CasoDeCorreo => ({ caso, texto, ts: texto, base: true });

/** TS lo limpia; la base no admite el texto sin limpiar. */
const limpiado = (caso: string, texto: string, ts: string): CasoDeCorreo => ({ caso, texto, ts, base: false });

/** Ninguno de los dos lo admite. */
const rechazado = (caso: string, texto: string): CasoDeCorreo => ({ caso, texto, ts: null, base: false });

export const CORREOS_VALIDOS: readonly CasoDeCorreo[] = [
  igual("simple", `persona${DOMINIO}`),
  igual("mínimo", "a@b"),
  igual("dominio .test", "persona@ejemplo.test"),
  igual("con signos y comillas", `o'x+y.z_w-1;--%${DOMINIO}`),
  igual("primer y último carácter de cada rango", "!?A~@!?~".toLowerCase()),
  igual(`de ${LARGO_MAXIMO_CORREO} caracteres`, deLargo(LARGO_MAXIMO_CORREO)),
  limpiado("con mayúsculas", "Persona@Ejemplo.EXAMPLE", `persona${DOMINIO}`),
  limpiado("con espacios en los extremos", `  persona${DOMINIO}  `, `persona${DOMINIO}`),
  limpiado(
    `de ${LARGO_MAXIMO_CORREO} caracteres entre espacios`,
    ` ${deLargo(LARGO_MAXIMO_CORREO)} `,
    deLargo(LARGO_MAXIMO_CORREO),
  ),
];

export const CORREOS_INVALIDOS: readonly CasoDeCorreo[] = [
  rechazado("vacío", ""),
  rechazado("solo espacios", "   "),
  rechazado("sin arroba", "ejemplo.example"),
  rechazado("con dos arrobas", `a@b${DOMINIO}`),
  rechazado("sin parte local", DOMINIO),
  rechazado("sin dominio", "persona@"),
  rechazado("con espacio interno", `a b${DOMINIO}`),
  rechazado("con tabulador interno", `a\tb${DOMINIO}`),
  rechazado("con tabulador al inicio", `\tpersona${DOMINIO}`),
  rechazado("con salto de línea al final", `persona${DOMINIO}\n`),
  rechazado("con espacio de no separación en un extremo", `\u00a0persona${DOMINIO}`),
  rechazado("con carácter nulo", `a\x00b${DOMINIO}`),
  rechazado("con un control", `a\x1fb${DOMINIO}`),
  rechazado("con DEL", `a\x7fb${DOMINIO}`),
  rechazado("con espacio de ancho cero U+200B", `a\u200bb${DOMINIO}`),
  rechazado("con guion blando U+00AD", `a\u00adb${DOMINIO}`),
  rechazado("con unión de palabras U+2060", `a\u2060b${DOMINIO}`),
  rechazado("con la marca árabe U+061C", `a\u061cb${DOMINIO}`),
  rechazado("con una inversión de dirección U+202E", `a\u202eb${DOMINIO}`),
  rechazado("con arroba de ancho completo", "persona\uff20ejemplo.example"),
  rechazado("con tilde en NFD", `cafe\u0301${DOMINIO}`),
  rechazado("con tilde en NFC", `caf\u00e9${DOMINIO}`),
  rechazado("con а cirílica", `\u0430dmin${DOMINIO}`),
  rechazado("con el signo Kelvin, que en minúscula es una k", `\u212alave${DOMINIO}`),
  rechazado("con un emoji", `a\u{1f600}${DOMINIO}`),
  rechazado(`de ${LARGO_MAXIMO_CORREO + 1} caracteres`, deLargo(LARGO_MAXIMO_CORREO + 1)),
];
