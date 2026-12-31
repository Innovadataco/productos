/**
 * El texto de una publicación, cifrado con la llave del cliente y atado a él y a su fila. La llave abierta
 * queda dentro: desde fuera solo se cifra, se descifra y se calcula la huella.
 */
import { abrirLlaveCliente, cifrarDato, descifrarDato, type LugarDelDato } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import type { Sobre } from "@/cifrado/sobre";
import { huellaDe } from "./huella";

export interface LlaveDeCliente {
  readonly clienteId: string;
  readonly version: number;
  /** Lo que hay en la fila de la llave: nulo si se destruyó. */
  readonly sobre: unknown;
  readonly llavero: Llavero;
}

export interface CifradorDeCliente {
  readonly clienteId: string;
  readonly version: number;
  /** `filaId` es el uuid de la fila de la publicación. */
  cifrarTexto(filaId: string, texto: string): Sobre;
  descifrarTexto(filaId: string, sobre: unknown): string;
  huella(xId: string): Buffer;
}

export function abrirCifradorDeCliente({ clienteId, version, sobre, llavero }: LlaveDeCliente): CifradorDeCliente {
  const llave = abrirLlaveCliente(clienteId, version, sobre, llavero);
  const lugar = (filaId: string): LugarDelDato => ({
    clienteId,
    version,
    tabla: "publicacion",
    campo: "texto_sobre",
    filaId,
  });
  return Object.freeze({
    clienteId,
    version,
    cifrarTexto: (filaId: string, texto: string) => cifrarDato(texto, lugar(filaId), llave),
    descifrarTexto: (filaId: string, cifrado: unknown) => descifrarDato(cifrado, lugar(filaId), llave),
    huella: (xId: string) => huellaDe(xId, llave),
  });
}
