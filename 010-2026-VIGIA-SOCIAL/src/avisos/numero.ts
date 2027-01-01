/**
 * El número de una persona: su forma única y su sobre. El sobre va atado al cliente, a la persona y a la versión de la
 * llave, no a la fila: el mismo pasa de la solicitud al destino y a la despedida. Ningún error repite lo escrito.
 */
import { cifrarDato, descifrarDato, type LugarDelDato } from "@/cifrado/llave-cliente";
import type { Sobre } from "@/cifrado/sobre";
import { ErrorMostrable } from "@/errores";

export interface ReglaDeNumero {
  /** Con el signo: «+57». */
  readonly prefijo: string;
  /** La forma de lo que sigue al prefijo. */
  readonly nacional: RegExp;
}

/** Hoy solo celulares de Colombia; otro país entra por código. Las pruebas inyectan la suya: no usan números reales. */
export const REGLA_COLOMBIA: ReglaDeNumero = { prefijo: "+57", nacional: /^3[0-9]{9}$/ };

/** Solo separadores que la gente escribe. Un salto de línea o un tabulador no lo son. */
const SEPARADORES = /[ ()-]/g;
const NO_VALIDO = "El número no es un celular válido.";

export function normalizarNumero(texto: string, regla: ReglaDeNumero = REGLA_COLOMBIA): string {
  const junto = typeof texto === "string" ? texto.replace(SEPARADORES, "") : "";
  const conPrefijo = junto.startsWith("+");
  if (conPrefijo && !junto.startsWith(regla.prefijo)) throw new ErrorMostrable(NO_VALIDO);
  const nacional = conPrefijo ? junto.slice(regla.prefijo.length) : junto;
  if (!regla.nacional.test(nacional)) throw new ErrorMostrable(NO_VALIDO);
  return `${regla.prefijo}${nacional}`;
}

/** Lo único del número que se muestra. */
export const terminaEn = (numero: string): string => numero.slice(-2);

export interface LugarDelNumero {
  readonly clienteId: string;
  readonly usuarioId: string;
  /** La de la llave del cliente. */
  readonly version: number;
}

const lugar = ({ clienteId, usuarioId, version }: LugarDelNumero): LugarDelDato => ({
  clienteId,
  version,
  tabla: "aviso_destino",
  campo: "numero_sobre",
  filaId: usuarioId,
});

export const cifrarNumero = (numero: string, donde: LugarDelNumero, llave: Buffer): Sobre =>
  cifrarDato(numero, lugar(donde), llave);

export const abrirNumero = (sobre: unknown, donde: LugarDelNumero, llave: Buffer): string =>
  descifrarDato(sobre, lugar(donde), llave);
