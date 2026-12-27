/**
 * La página de «sitio en mantenimiento» de BanRep, reconocida por su FORMA y no por una frase (INV-SPEC-25). El SDMX viejo
 * (nsi-jax-ws) está retirado y responde a todo un 200 SIN Content-Type con una página HTML corta. Es mantenimiento solo si:
 *   - el estado es exactamente 200 (un 204, un 500 o un 403 no lo son);
 *   - el encabezado Content-Type falta (uno vacío o cualquier tipo no cuenta; con text/html es un bloqueo, otra rama);
 *   - el cuerpo cabe en TOPE_BYTES_MANTENIMIENTO y es un documento HTML (tras el BOM y los espacios, empieza por
 *     `<!doctype html` o `<html`, sin distinguir mayúsculas).
 * El cuerpo se lee con tope (se corta y se cancela el flujo al pasarlo) y respetando la señal de aborto del pedido. Nunca
 * lanza. Del texto de la respuesta solo se mira si empieza como un documento HTML: no se guarda ni se copia a ningún
 * código, detalle ni reporte. Módulo puro: sin el lector XML ni el SDMX (tests/unit/lib/lectores-candado.test.ts).
 */
import type { RespuestaHttp } from "../../lib/http-acotado";

/** La página real pesa 8.108 bytes (verificada el 2026-12-27); 16.384 deja margen sin dar pie a un cuerpo grande. */
export const TOPE_BYTES_MANTENIMIENTO = 16_384;
const ESTADO_MANTENIMIENTO = 200;
const INICIO_DE_DOCUMENTO_HTML = /^(?:<!doctype\s+html(?=[\s>]|$)|<html(?=[\s>/]|$))/i;

/** ¿Los bytes (UTF-8, tras el BOM y los espacios) empiezan como un documento HTML? */
export function esDocumentoHtml(bytes: Uint8Array): boolean {
  return INICIO_DE_DOCUMENTO_HTML.test(new TextDecoder("utf-8").decode(bytes).replace(/^[\s\uFEFF]+/, ""));
}

const nada = (): undefined => undefined;

function unir(partes: readonly Uint8Array[], total: number): Uint8Array {
  const salida = new Uint8Array(total);
  let posicion = 0;
  for (const parte of partes) {
    salida.set(parte, posicion);
    posicion += parte.byteLength;
  }
  return salida;
}

/** El cuerpo entero si cabe en el tope; null si lo pasa (se cancela el flujo), si falla o si el pedido se aborta. */
async function leerConTope(cuerpo: ReadableStream<Uint8Array>, senal: AbortSignal): Promise<Uint8Array | null> {
  if (senal.aborted) {
    void cuerpo.cancel().catch(nada);
    return null;
  }
  const partes: Uint8Array[] = [];
  let total = 0;
  let lector: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const cancelar = (): void => void lector?.cancel().catch(nada);
  senal.addEventListener("abort", cancelar, { once: true });
  try {
    lector = cuerpo.getReader();
    for (let parte = await lector.read(); !parte.done; parte = await lector.read()) {
      total += parte.value.byteLength;
      if (total > TOPE_BYTES_MANTENIMIENTO) {
        await lector.cancel().catch(nada);
        return null;
      }
      partes.push(parte.value);
    }
  } catch {
    return null;
  } finally {
    senal.removeEventListener("abort", cancelar);
  }
  return senal.aborted ? null : unir(partes, total);
}

export interface RevisionMantenimiento {
  readonly mantenimiento: boolean;
  /** Equivalente a la respuesta que se revisó: si se leyó el cuerpo, ya sin él (consumido o cancelado). */
  readonly respuesta: RespuestaHttp;
}

/**
 * ¿Es la página de mantenimiento? Solo una respuesta con estado 200 y sin Content-Type se mira (y solo entonces se toca el
 * cuerpo); cualquier otra vuelve intacta y `mantenimiento: false`. La respuesta que vuelve de una revisada conserva
 * estado, `ok` y encabezados, y sigue sin Content-Type: quien la consuma la rechaza igual que antes (BANREP_TIPO). No lanza.
 */
export async function revisarMantenimiento(respuesta: RespuestaHttp, senal: AbortSignal): Promise<RevisionMantenimiento> {
  if (respuesta.status !== ESTADO_MANTENIMIENTO || respuesta.headers.get("content-type") !== null) return { mantenimiento: false, respuesta };
  const sinCuerpo: RespuestaHttp = { ok: respuesta.ok, status: respuesta.status, headers: respuesta.headers, body: null };
  const cuerpo = respuesta.body;
  if (cuerpo === null) return { mantenimiento: false, respuesta: sinCuerpo };
  if (Number(respuesta.headers.get("content-length")) > TOPE_BYTES_MANTENIMIENTO) {
    void cuerpo.cancel().catch(nada);
    return { mantenimiento: false, respuesta: sinCuerpo };
  }
  const bytes = await leerConTope(cuerpo, senal);
  return { mantenimiento: bytes !== null && esDocumentoHtml(bytes), respuesta: sinCuerpo };
}
