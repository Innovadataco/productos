/**
 * Enlaces a la página oficial de cada fuente del catálogo (frente datos-oficiales-pantalla, C6a). Son páginas para
 * personas, no las API que usan los exportadores (src/datos-oficiales/fuentes/*: no se importan aquí, arrastrarían el
 * cliente HTTP). Verificadas con un GET público desde el Mac el 2026-11-22 (respondieron 200):
 * - la TRM, la ficha del dataset 32sa-8pi3 en datos.gov.co (la dirección corta /d/32sa-8pi3 redirige a esta);
 * - la TPM y la IBR, el portal de estadísticas del Banco de la República (suameca); las páginas de cada serie en
 *   www.banrep.gov.co no se pudieron verificar (devuelven un captcha a un cliente automático), así que no se enlazan;
 * - el IPC, la página del IPC del DANE.
 * Al pintar se vuelve a validar (enlaceSeguro): solo https, un host de la lista, sin usuario ni puerto, y solo en su forma
 * canónica (la misma que deja el analizador de URL: sin barras invertidas, tabuladores, saltos, espacios, comillas, puerto
 * por defecto ni mayúsculas en el host; revisión security-reviewer de C6b). Lo que no cumple queda como texto.
 */
import { HOST_BVC, HOST_SFC, referenciaAceptada, type FuenteReferencia } from "@/datos-oficiales/decretos/dominio-emisor";

export const HOSTS_FUENTES: ReadonlySet<string> = new Set(["www.datos.gov.co", "suameca.banrep.gov.co", "www.dane.gov.co"]);

const BANREP = "https://suameca.banrep.gov.co/estadisticas-economicas/";

const ENLACES: ReadonlyMap<string, string> = new Map([
  ["sfc:32sa-8pi3", "https://www.datos.gov.co/Econom-a-y-Finanzas/Tasa-de-Cambio-Representativa-del-Mercado-TRM/32sa-8pi3"],
  ["banrep:DF_CBR_DAILY_HIST.IRCBRM01.PA", BANREP],
  ["banrep:DF_IBR_DAILY_HIST.IRIBRM03.ER", BANREP],
  ["dane:anex-IPC-Indices", "https://www.dane.gov.co/index.php/estadisticas-por-tema/precios-y-costos/indice-de-precios-al-consumidor-ipc"],
]);

/**
 * El enlace tal cual si es https a un host de la lista (por defecto, la de las fuentes), sin usuario ni puerto y ya en su
 * forma canónica (`href` igual al que deja el analizador: lo que el navegador abriría es exactamente lo validado); si no, null.
 */
export function enlaceSeguro(href: string, hosts: ReadonlySet<string> = HOSTS_FUENTES): string | null {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  const limpio = u.href === href && u.protocol === "https:" && hosts.has(u.hostname) && u.username === "" && u.password === "" && u.port === "";
  return limpio ? href : null;
}

/** La página oficial de una fuente del catálogo (sfc:…, banrep:… o dane:…), o null si no tiene. */
export function enlaceDeFuente(fuente: string): string | null {
  const href = ENLACES.get(fuente);
  return href === undefined ? null : enlaceSeguro(href);
}

// ───────────── La referencia oficial de un decreto (frente datos-oficiales-decretos-pantalla, C6b) ─────────────

/**
 * Los hosts FIJOS de las referencias https de un decreto: la SFC y la BVC. NO deciden: la decisión de qué referencia es enlace es solo de
 * `referenciaAceptada` (dominio-emisor.ts), que además admite la página del emisor de la especie (su dominio sale de la base, por especie, y no es fijo).
 * Se conservan como conjunto para las pruebas y para quien necesite saber cuáles son (tests/unit/pantalla-datos-oficiales/fuentes.test.ts).
 */
export const HOSTS_REFERENCIAS: ReadonlySet<string> = new Set([HOST_SFC, HOST_BVC]);

export type ReferenciaPintada =
  | { readonly tipo: "ENLACE"; readonly href: string; readonly fuente: FuenteReferencia }
  | { readonly tipo: "RADICADO"; readonly radicado: string }
  | { readonly tipo: "TEXTO"; readonly texto: string };

const PREFIJO_RADICADO = "sfc:";

/**
 * Enlace solo si `referenciaAceptada` la respalda: https en forma canónica a la SFC, a la BVC o a un host del dominio del emisor de SU especie
 * (`dominioEmisor`, OBLIGATORIO: null si la especie no tiene; olvidarlo no compila); el radicado de la SFC, texto con su número; lo demás, texto tal cual
 * (para que se vea qué es y se corrija).
 */
export function referenciaOficial(referencia: string, dominioEmisor: string | null): ReferenciaPintada {
  const fuente = referenciaAceptada(referencia, dominioEmisor);
  if (fuente === null) return { tipo: "TEXTO", texto: referencia };
  if (referencia.startsWith(PREFIJO_RADICADO)) return { tipo: "RADICADO", radicado: referencia.slice(PREFIJO_RADICADO.length) };
  return { tipo: "ENLACE", href: referencia, fuente };
}
