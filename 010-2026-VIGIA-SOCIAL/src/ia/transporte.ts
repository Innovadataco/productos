/**
 * La única salida a la red: un POST directo con `node:http` o `node:https` y un `Agent` propio, que no mira el proxy del
 * entorno (ni la variable, ni el argumento, ni el archivo de configuración de Node). No sigue redirecciones: entrega el
 * estado tal cual. Cada llamada abre su conexión y no la reutiliza.
 */
import { Agent as AgenteHttp, request as pedirHttp } from "node:http";
import { Agent as AgenteHttps, request as pedirHttps } from "node:https";

export interface RespuestaCruda {
  readonly estado: number;
  readonly codificacion: string | undefined;
  readonly cuerpo: AsyncIterable<Uint8Array>;
  /** Suelta la conexión, se haya leído o no el cuerpo. */
  cerrar(): void;
}

export interface Pedido {
  readonly cuerpo: string;
  /** Cortarla aborta la conexión, también a mitad del cuerpo. */
  readonly senal: AbortSignal;
}

export type Transporte = (url: URL, pedido: Pedido) => Promise<RespuestaCruda>;

export const transporteDirecto: Transporte = (url, { cuerpo, senal }) =>
  new Promise((resolver, rechazar) => {
    const seguro = url.protocol === "https:";
    const opciones = {
      method: "POST",
      agent: new (seguro ? AgenteHttps : AgenteHttp)({ keepAlive: false }),
      signal: senal,
      headers: {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(cuerpo, "utf8"),
        "accept-encoding": "identity",
      },
    };
    const solicitud = (seguro ? pedirHttps : pedirHttp)(url, opciones, (respuesta) => {
      // Un corte después de dejar de leer no puede tumbar el proceso; quien está leyendo lo recibe igual.
      respuesta.on("error", () => {});
      resolver({
        estado: respuesta.statusCode ?? 0,
        codificacion: respuesta.headers["content-encoding"],
        cuerpo: respuesta,
        cerrar: () => void respuesta.destroy(),
      });
    });
    solicitud.on("error", rechazar);
    // Un 101 con «Upgrade» cierra sin respuesta ni error. Tras responder, este rechazo no hace nada.
    solicitud.on("close", () => rechazar(new Error("cerrada sin respuesta")));
    solicitud.end(cuerpo);
  });
