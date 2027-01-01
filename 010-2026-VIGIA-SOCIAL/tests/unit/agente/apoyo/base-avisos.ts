/** Base de mentira para los ciclos de avisos: anota cada sentencia, sus valores y en qué transacción fue. Datos inventados. */
import { randomBytes } from "node:crypto";
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import { cifrarNumero } from "@/avisos/numero";
import { abrirLlaveCliente, generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Transaccion } from "@/db/con-cliente";
import { crearRegistro } from "@/registro/log";
import { numeroDePrueba } from "../../../apoyo/numeros";

export const LLAVERO: LlaveroVigente = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]), tandas: new Map() };
export const SIN_CLAVE: LlaveroVigente = { activa: "", claves: new Map(), tandas: new Map() };

export const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function llaveDe(cliente: string) {
  const { sobre } = generarLlaveCliente(cliente, 1, LLAVERO);
  const llave = abrirLlaveCliente(cliente, 1, sobre, LLAVERO);
  const sobreDe = (usuario: string, n: number) =>
    cifrarNumero(numeroDePrueba(n), { clienteId: cliente, usuarioId: usuario, version: 1 }, llave);
  return { sobre, sobreDe };
}

export interface Sentencia {
  readonly cliente: string;
  readonly tx: number;
  readonly sql: string;
  readonly valores: readonly unknown[];
}

export type Responder = (s: Sentencia) => unknown;

export function crearBaseDeAvisos(responder: Responder) {
  const sentencias: Sentencia[] = [];
  let transacciones = 0;
  let abiertas = 0;
  const enCliente = (cliente: string) => async <T>(fn: (tx: Transaccion) => Promise<T>): Promise<T> => {
    const tx = (transacciones += 1);
    abiertas += 1;
    const correr = async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      const s = { cliente, tx, sql: partes.join("?").replace(/\s+/g, " ").trim(), valores };
      sentencias.push(s);
      return responder(s) ?? [];
    };
    const falsa = {
      $queryRaw: correr,
      $executeRaw: correr,
      parametro: { findFirst: async () => null, findMany: async () => [] },
    };
    try {
      return await fn(falsa as unknown as Transaccion);
    } finally {
      abiertas -= 1;
    }
  };
  /** Las de una función, por su nombre sin el prefijo. */
  const llamadas = (funcion: string) => sentencias.filter((s) => s.sql.includes(`vs010_aviso_${funcion}(`));
  return { enCliente, sentencias, llamadas, abiertas: () => abiertas };
}

export function crearRegistroDePrueba() {
  const lineas: Array<Record<string, unknown>> = [];
  const registro = crearRegistro({ nivel: "debug", escribir: (l) => lineas.push(JSON.parse(l)) });
  return { registro, lineas, texto: () => JSON.stringify(lineas), dichas: () => lineas.map((l) => l.msg) };
}
