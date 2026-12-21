/**
 * INV-SPEC-17 / D-042 · el dominio del emisor de una especie y la regla de qué referencias de un decreto se aceptan. Módulo PURO y sin
 * dependencias (lo importan la escritura, la pantalla y la hoja; ninguno decide por su cuenta con `endsWith` ni `new URL`: todos preguntan aquí).
 * - `validarDominioEmisor`: qué dominio se guarda de una especie (el registrable, en ASCII minúscula; los subdominios los cubre `hostEnDominio`).
 * - `hostDeReferencia`: el host de una referencia https en forma canónica y bien formada (lo que el navegador abriría es exactamente lo validado).
 * - `hostEnDominio`: igual o subdominio, con límite de punto.
 * - `referenciaAceptada`: quién respalda la referencia: la SFC (su página o el radicado `sfc:`), la BVC (hosts fijos y exactos) o la página del
 *   emisor de la especie (su dominio guardado o un subdominio). Sin dominio guardado, el https de un emisor no vale, y un dominio guardado que no pase
 *   `validarDominioEmisor` (la base solo exige el formato: `com.co`, `www.`, `xn--`…) se trata como ausente (falla cerrado).
 * Los códigos de motivo son fijos y nunca repiten lo que se escribió.
 */

export type ResultadoDominio = { readonly ok: true; readonly dominio: string } | { readonly ok: false; readonly motivo: string };

/** Quién respalda la referencia de un decreto: la SFC (página o radicado), la BVC o la página del emisor de la especie. */
export type FuenteReferencia = "SFC" | "BVC" | "EMISOR";

/** Los hosts fijos y exactos de la SFC y la BVC (públicos). */
export const HOST_SFC = "www.superfinanciera.gov.co";
export const HOST_BVC = "www.bvc.com.co";

const MAX_DOMINIO = 253;
const MAX_REFERENCIA = 500;
const ETIQUETA = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const ULTIMA_ETIQUETA = /^[a-z]{2,63}$/;
/** Primeras etiquetas genéricas (sufijos públicos de uso común): `com.co`, `gov.co`, `co.uk`… no son el dominio de nadie. */
const PRIMERA_GENERICA: ReadonlySet<string> = new Set(["com", "net", "org", "gov", "gob", "edu", "mil", "nom", "co", "ac"]);
const RADICADO_SFC = /^sfc:[A-Za-z0-9._-]{1,60}$/;
/**
 * Los caracteres que se admiten en la ruta, la consulta y el ancla: EXACTAMENTE los del CHECK de la base (dividendo_decretado_referencia_chk), sin «@» ni
 * ningún otro. Las que el analizador deja pasar sin codificar y que no son de una página corriente (la arroba, la barra vertical, el acento circunflejo, los
 * corchetes…) no. tests/unit/datos-oficiales/decretos/espejo-check.test.ts ata este conjunto al de la migración.
 */
export const RUTA_SEGURA = /^[A-Za-z0-9._~/?=&%#:+-]+$/;
const SOLO_DIGITOS_Y_PUNTOS = /^[0-9.]+$/;

const rechazo = (motivo: string): ResultadoDominio => ({ ok: false, motivo });

/** Valida el dominio que se guarda de una especie. Devuelve el mismo texto si es válido; si no, un motivo fijo (nunca el texto). */
export function validarDominioEmisor(texto: unknown): ResultadoDominio {
  if (typeof texto !== "string") return rechazo("DOMINIO_NO_ES_TEXTO");
  if (texto.length === 0 || texto.length > MAX_DOMINIO) return rechazo("DOMINIO_LARGO");
  const etiquetas = texto.split(".");
  if (etiquetas.length < 2) return rechazo("DOMINIO_UNA_ETIQUETA");
  // Como el CHECK de la base (position('xn--' in ...) = 0): «xn--» en CUALQUIER parte, no solo al inicio de una etiqueta.
  if (etiquetas.some((e) => e.includes("xn--"))) return rechazo("DOMINIO_PUNYCODE");
  if (!etiquetas.every((e) => ETIQUETA.test(e))) return rechazo("DOMINIO_FORMATO");
  if (!ULTIMA_ETIQUETA.test(etiquetas[etiquetas.length - 1]!)) return rechazo("DOMINIO_FORMATO");
  if (PRIMERA_GENERICA.has(etiquetas[0]!)) return rechazo("DOMINIO_GENERICO");
  // Se guarda el dominio registrable: «www.» al inicio es un subdominio, y los subdominios (www incluido) ya los cubre hostEnDominio.
  if (etiquetas[0] === "www") return rechazo("DOMINIO_CON_WWW");
  return { ok: true, dominio: texto };
}

/**
 * Las etiquetas del host con el criterio del CHECK de la base (referencia): al menos dos, cada una LDH de 1 a 63 y la última solo letras (espejo-check.test.ts lo ata).
 * El tope de 253 caracteres NO es del CHECK de la referencia (que solo limita el total a 500): es el del CHECK de `dominioEmisor`, y aquí es una restricción más estricta de la app.
 */
function hostBienFormado(host: string): boolean {
  if (host.length > MAX_DOMINIO) return false;
  const etiquetas = host.split(".");
  return etiquetas.length >= 2 && etiquetas.every((e) => ETIQUETA.test(e)) && ULTIMA_ETIQUETA.test(etiquetas[etiquetas.length - 1]!);
}

/** El host de una referencia https en forma canónica y bien formada; null si no lo es. */
export function hostDeReferencia(referencia: string): string | null {
  if (typeof referencia !== "string" || referencia.length > MAX_REFERENCIA) return null;
  let u: URL;
  try {
    u = new URL(referencia);
  } catch {
    return null;
  }
  if (u.href !== referencia || u.protocol !== "https:") return null;
  if (u.username !== "" || u.password !== "" || u.port !== "") return null;
  const host = u.hostname;
  if (host.startsWith("[") || host.endsWith(".") || SOLO_DIGITOS_Y_PUNTOS.test(host)) return null;
  if (!hostBienFormado(host)) return null;
  // Exactamente el CHECK: «/» y al menos UN carácter más de la clase, y «?» y «#» cuentan aunque queden vacíos («/?», «/#» y «/?#» valen; «/» solo, no).
  // Se toma del texto original (href === referencia, sin usuario ni puerto): WHATWG deja search y hash en "" cuando están vacíos y los perdería.
  const resto = referencia.slice("https://".length + host.length);
  if (resto.length < 2 || !RUTA_SEGURA.test(resto)) return null;
  return host;
}

/** ¿El host es el dominio o un subdominio suyo, con límite de punto? */
export function hostEnDominio(host: string, dominio: string): boolean {
  return host === dominio || host.endsWith(`.${dominio}`);
}

/** Quién respalda la referencia, dado el dominio guardado de la especie (null si no tiene); null si nadie. */
export function referenciaAceptada(referencia: string, dominio: string | null): FuenteReferencia | null {
  if (typeof referencia === "string" && RADICADO_SFC.test(referencia)) return "SFC";
  const host = hostDeReferencia(referencia);
  if (host === null) return null;
  if (host === HOST_SFC) return "SFC";
  if (host === HOST_BVC) return "BVC";
  // Falla cerrado: el dominio lo escribe inv_dueno por psql y la base solo exige FORMATO; uno que no pase validarDominioEmisor (com.co, www., xn--…) se trata como ausente.
  return typeof dominio === "string" && validarDominioEmisor(dominio).ok && hostEnDominio(host, dominio) ? "EMISOR" : null;
}
