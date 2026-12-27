/**
 * El pedido al SDMX público de BanRep (fase C, C2c), desde el Mac del dueño. Uno solo por corrida, por
 * pedirBytesAcotado (src/lib/http-acotado.ts): sin seguir redirecciones, con plazo total y tope de bytes (el del lector
 * XML). Sin User-Agent propio ni nada que imite un navegador, sin reintentos ni cookies: NADA SE EVADE. Si BanRep
 * bloquea, el dueño abre la misma URL en su navegador, resuelve el desafío él mismo y repite con --archivo.
 * - BANREP_BLOQUEADO: una página HTML en vez del XML (content-type text/html o XHTML: detalle HTML; el cuerpo no se lee)
 *   o un 403 o un 429 (detalle HTTP_<n>). Una redirección al desafío llega como BANREP_RED (fetch rechaza con
 *   `redirect: "error"`): el reporte lo dice.
 * - BANREP_TIPO: otro tipo de contenido que no es XML ni HTML, o un charset distinto de UTF-8 (no se adivina un bloqueo).
 *   Para saberlo se mira solo el encabezado content-type de la respuesta, sin tocar el cuerpo (salvo el 200 sin tipo, cuyo
 *   cuerpo se lee con tope: INV-SPEC-25, BANREP_MANTENIMIENTO, abajo).
 * - BANREP_MANTENIMIENTO (INV-SPEC-25): la página de sitio fuera de servicio del SDMX viejo, reconocida por su forma: un 200
 *   SIN content-type, con un cuerpo corto que es un documento HTML (banrep-mantenimiento.ts). Es el único caso en que se lee
 *   el cuerpo de una respuesta sin tipo, con tope y con la señal del pedido; cualquier otra sin tipo sigue siendo BANREP_TIPO.
 * - Lo demás queda como lo da pedirBytesAcotado: BANREP_RED, BANREP_HTTP_<n> (un 500 HTML puede ser caída o bloqueo: no
 *   se adivina) y BANREP_FORMATO (vacío o más grande que el tope).
 * Nunca lanza.
 */
import { pedirBytesAcotado, type BuscarHttp } from "../../lib/http-acotado";
import { TOPES_XML } from "../../lib/xml-acotado";
import { revisarMantenimiento } from "./banrep-mantenimiento";
import { falloBanrep, urlBanrep, type CodigoBanrep, type FalloBanrep, type SerieBanrep } from "./banrep-series";

/** POR VERIFICAR: el Accept que da 200 (lo pedido en JSON o CSV da 406; el XML respondió el 2026-11-21). */
export const ACCEPT_BANREP = "application/vnd.sdmx.genericdata+xml;version=2.1, application/xml;q=0.9";
/** Los tipos de un SDMX-ML genérico. POR VERIFICAR: cuál manda BanRep en una respuesta buena. */
export const TIPOS_SDMX: readonly string[] = Object.freeze(["application/vnd.sdmx.genericdata+xml", "application/xml", "text/xml"]);
/** El tope del cuerpo es el del lector XML: lo que pase de ahí no se podría leer. */
export const BYTES_MAXIMOS_BANREP = TOPES_XML.bytes;
/** Cada pedido tardó de 6 a 9 s el 2026-11-21 (la TPM desde 2000 pesó 1,75 MB). 60 s, con margen: POR VERIFICAR. */
export const TIEMPO_MAXIMO_BANREP_MS = 60_000;
const PREFIJO = "BANREP";
const ESTADOS_DE_BLOQUEO: ReadonlySet<string> = new Set([`${PREFIJO}_HTTP_403`, `${PREFIJO}_HTTP_429`]);
const TIPOS_HTML: ReadonlySet<string> = new Set(["text/html", "application/xhtml+xml"]);

export type PedidoBanrep = { readonly ok: true; readonly bytes: Uint8Array } | FalloBanrep;

type Entorno = Readonly<Record<string, string | undefined>>;

/**
 * ¿El entorno apaga la verificación del certificado (Node la apaga con NODE_TLS_REJECT_UNAUTHORIZED exactamente «0»)?
 * Entonces un intermediario podría servir una serie falsa que el lector no distingue: el exportador no pide así.
 */
export function tlsDesactivado(entorno: Entorno): boolean {
  return entorno.NODE_TLS_REJECT_UNAUTHORIZED === "0";
}

const esHtml = (contentType: string | null): boolean => TIPOS_HTML.has((contentType ?? "").split(";")[0]!.trim().toLowerCase());

/** El fallo de una respuesta con un tipo no aceptado: página HTML con tipo (bloqueo), página de mantenimiento sin tipo, u otro. */
function falloDeTipo(visto: { readonly contentType: string | null; readonly mantenimiento: boolean }): FalloBanrep {
  if (esHtml(visto.contentType)) return falloBanrep("BANREP_BLOQUEADO", "HTML");
  return visto.mantenimiento ? falloBanrep("BANREP_MANTENIMIENTO") : falloBanrep("BANREP_TIPO");
}

/** Los bytes del SDMX del dataflow de `serie` desde el año de `desde`, o el fallo. No lanza. */
export async function pedirSdmxBanrep(serie: SerieBanrep, desde: Date, buscar: BuscarHttp): Promise<PedidoBanrep> {
  // Se anota el content-type que llegó (para distinguir una página HTML de otro tipo) y, solo si falta con un 200, si el
  // cuerpo es la página de mantenimiento; la respuesta pasa intacta salvo ese caso (sin tipo: igual falla como BANREP_TIPO).
  const visto: { contentType: string | null; mantenimiento: boolean } = { contentType: null, mantenimiento: false };
  const anotando: BuscarHttp = async (url, init) => {
    const respuesta = await buscar(url, init);
    visto.contentType = respuesta.headers.get("content-type");
    const revisada = await revisarMantenimiento(respuesta, init.signal);
    visto.mantenimiento = revisada.mantenimiento;
    return revisada.respuesta;
  };
  const r = await pedirBytesAcotado(anotando, urlBanrep(serie, desde), {
    prefijo: PREFIJO,
    headers: { Accept: ACCEPT_BANREP },
    bytesMaximos: BYTES_MAXIMOS_BANREP,
    tiempoMaximoMs: TIEMPO_MAXIMO_BANREP_MS,
    tiposAceptados: TIPOS_SDMX,
  });
  if (r.ok) return r;
  if (r.codigo === `${PREFIJO}_TIPO`) return falloDeTipo(visto);
  if (ESTADOS_DE_BLOQUEO.has(r.codigo)) return falloBanrep("BANREP_BLOQUEADO", r.codigo.slice(PREFIJO.length + 1));
  return falloBanrep(r.codigo as CodigoBanrep);
}
