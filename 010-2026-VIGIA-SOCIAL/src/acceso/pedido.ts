import "server-only";

export type PedidoDePost = Readonly<{ origen: string | null; cookies: string | null; cuerpo: unknown }>;

export const TOPE_DE_CUERPO_BYTES = 32 * 1024;
const TIPO_ADMITIDO = "application/json";

/**
 * Lee solo Origin, Cookie y el cuerpo (JSON, tope 32 KB). Nunca Host, X-Forwarded-* ni la dirección del pedido.
 * Un cuerpo ilegible, de otro tipo o grande llega como `undefined`: el registro y la entrada responden 400. Salir y
 * elegir cliente no usan el cuerpo y no lo miran.
 */
export async function leerPedido(request: Request): Promise<PedidoDePost> {
  return Object.freeze({
    origen: request.headers.get("origin"),
    cookies: request.headers.get("cookie"),
    cuerpo: await leerCuerpo(request),
  });
}

async function leerCuerpo(request: Request): Promise<unknown> {
  if (!esJson(request.headers.get("content-type"))) return undefined;
  // Lo declarado solo sirve para rechazar antes: el tope de verdad se cuenta al leer.
  if (Number(request.headers.get("content-length")) > TOPE_DE_CUERPO_BYTES) return undefined;
  try {
    const bytes = await leerConTope(request.body);
    return bytes === null ? undefined : JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    // Cortado, ya leído, no es UTF-8 o no es JSON: para quien llama es lo mismo, un pedido inválido.
    return undefined;
  }
}

/** El tipo sin parámetros: `text/plain; a=application/json` no es JSON. */
function esJson(tipo: string | null): boolean {
  return tipo?.split(";")[0]?.trim().toLowerCase() === TIPO_ADMITIDO;
}

/** Los bytes del cuerpo, o null si no hay o pasa del tope. Al pasarse deja de leer. */
async function leerConTope(cuerpo: ReadableStream<Uint8Array> | null): Promise<Buffer | null> {
  if (!cuerpo) return null;
  const lector = cuerpo.getReader();
  const trozos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) return Buffer.concat(trozos);
    total += value.byteLength;
    if (total > TOPE_DE_CUERPO_BYTES) {
      // Sin esperar: una corriente que no conteste a la cancelación no puede retener la respuesta.
      void lector.cancel().catch(() => undefined);
      return null;
    }
    trozos.push(value);
  }
}
