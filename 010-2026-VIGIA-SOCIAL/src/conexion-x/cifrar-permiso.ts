/**
 * El permiso de X y el verificador PKCE, cifrados con la llave del cliente y atados a su fila. La llave abierta
 * queda dentro y lo abierto sale envuelto en `Secreto`.
 */
import { ErrorCifrado } from "@/cifrado/errores";
import { abrirLlaveCliente, cifrarDato, descifrarDato, type LugarDelDato } from "@/cifrado/llave-cliente";
import type { Sobre } from "@/cifrado/sobre";
import type { LlaveDeCliente } from "@/lectura/cifrar-publicacion";
import { Secreto } from "@/x/secreto";

/** La fila se selló con otra versión de la llave: no se intenta abrir. */
export class ErrorVersionDeLlave extends ErrorCifrado {
  constructor() {
    super("El dato se cifró con otra versión de la llave del cliente.");
    this.name = "ErrorVersionDeLlave";
  }
}

export function exigirVersionDeLlave(cifrador: { readonly version: number }, llaveVersion: number): void {
  if (cifrador.version !== llaveVersion) throw new ErrorVersionDeLlave();
}

export interface TokensX {
  readonly acceso: Secreto;
  readonly renovacion: Secreto;
}

export interface CifradorDePermiso {
  readonly clienteId: string;
  readonly version: number;
  /** `filaId` es el uuid de la fila de la autorización. */
  cifrarPermiso(filaId: string, tokens: TokensX): Sobre;
  abrirPermiso(filaId: string, sobre: unknown): TokensX;
  /** `filaId` es el uuid de la fila del intento. */
  cifrarVerificador(filaId: string, verificador: Secreto): Sobre;
  abrirVerificador(filaId: string, sobre: unknown): Secreto;
}

/** Para la llave de un cliente que no abre: así la cola corre y abandona cada fila a su plazo. */
export function cifradorQueNoAbre(clienteId: string): CifradorDePermiso {
  const negar = (): never => {
    throw new ErrorCifrado("La llave del cliente no abre.");
  };
  return Object.freeze({
    clienteId,
    version: 0,
    cifrarPermiso: negar,
    abrirPermiso: negar,
    cifrarVerificador: negar,
    abrirVerificador: negar,
  });
}

/** Abre el permiso de una fila, comprobando antes la versión de la llave. */
export function abrirDeFila(
  cifrador: CifradorDePermiso,
  fila: { readonly id: string; readonly permisoSobre: unknown; readonly llaveVersion: number },
): TokensX {
  exigirVersionDeLlave(cifrador, fila.llaveVersion);
  return cifrador.abrirPermiso(fila.id, fila.permisoSobre);
}

/** El error de `JSON.parse` repite parte del texto: no se propaga. */
function leerTokens(texto: string): TokensX {
  try {
    const { a, r } = JSON.parse(texto) as { a?: unknown; r?: unknown };
    return Object.freeze({ acceso: new Secreto(a as string), renovacion: new Secreto(r as string) });
  } catch {
    throw new ErrorCifrado("El permiso guardado no tiene la forma esperada.");
  }
}

export function abrirCifradorDePermiso({ clienteId, version, sobre, llavero }: LlaveDeCliente): CifradorDePermiso {
  const llave = abrirLlaveCliente(clienteId, version, sobre, llavero);
  const lugar = (tabla: string, campo: string, filaId: string): LugarDelDato => ({
    clienteId,
    version,
    tabla,
    campo,
    filaId,
  });
  const permiso = (filaId: string) => lugar("x_autorizacion", "permiso_sobre", filaId);
  const intento = (filaId: string) => lugar("x_intento", "verificador_sobre", filaId);
  return Object.freeze({
    clienteId,
    version,
    cifrarPermiso: (filaId: string, { acceso, renovacion }: TokensX) =>
      cifrarDato(JSON.stringify({ a: acceso.revelar(), r: renovacion.revelar() }), permiso(filaId), llave),
    abrirPermiso: (filaId: string, cifrado: unknown) => leerTokens(descifrarDato(cifrado, permiso(filaId), llave)),
    cifrarVerificador: (filaId: string, v: Secreto) => cifrarDato(v.revelar(), intento(filaId), llave),
    abrirVerificador: (filaId: string, cifrado: unknown) =>
      new Secreto(descifrarDato(cifrado, intento(filaId), llave)),
  });
}
