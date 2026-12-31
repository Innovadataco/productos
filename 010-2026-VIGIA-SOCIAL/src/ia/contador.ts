/**
 * El contador de gasto: sin reserva no sale ninguna llamada. Reservar ya cobra y ya anota la llamada; liquidar ajusta.
 * Así un proceso que se cae a mitad no pierde el gasto. El de memoria no guarda nada entre corridas.
 */
import { randomUUID } from "node:crypto";
import type { Medida, NanoUsd } from "./contrato";
import { ErrorIa } from "./fallos";

export type Reserva = { readonly ok: true; readonly id: string } | { readonly ok: false };

/** Nace atado a un cliente: por eso no recibe su id. */
export interface ContadorGasto {
  /** Atómica: o cobra el máximo entero o no cobra nada. */
  reservar(maximo: NanoUsd): Promise<Reserva>;
  /** Una sola vez por id. */
  liquidar(id: string, medida: Medida): Promise<void>;
}

export interface Topes {
  readonly gasto: NanoUsd;
  /** Con un proveedor sin costo, es el que corta. */
  readonly llamadas?: number;
}

export interface Resumen {
  /** Incluye las reservas sin liquidar. */
  readonly gastado: NanoUsd;
  readonly llamadas: number;
  readonly duracionMs: number;
}

export interface ContadorEnMemoria extends ContadorGasto {
  resumen(): Resumen;
}

export function esContador(valor: unknown): valor is ContadorGasto {
  if (typeof valor !== "object" || valor === null) return false;
  const { reservar, liquidar } = valor as Partial<Record<keyof ContadorGasto, unknown>>;
  return typeof reservar === "function" && typeof liquidar === "function";
}

function exigirEnteros(...valores: readonly number[]): void {
  if (!valores.every((valor) => Number.isSafeInteger(valor) && valor >= 0)) throw new ErrorIa("MONTO_INVALIDO");
}

export function crearContadorEnMemoria({ gasto, llamadas = Number.MAX_SAFE_INTEGER }: Topes): ContadorEnMemoria {
  exigirEnteros(gasto, llamadas);
  const pendientes = new Map<string, NanoUsd>();
  let total: Resumen = Object.freeze({ gastado: 0, llamadas: 0, duracionMs: 0 });
  /** Se cierra cuando el peor costo se quedó corto: las siguientes reservas ya no son de fiar. */
  let cerrado = false;

  return Object.freeze({
    // Sin ningún `await` entre mirar el saldo y cobrar: eso la hace atómica.
    async reservar(maximo: NanoUsd): Promise<Reserva> {
      exigirEnteros(maximo);
      if (cerrado || total.llamadas >= llamadas || total.gastado + maximo > gasto) return Object.freeze({ ok: false });
      const id = randomUUID();
      pendientes.set(id, maximo);
      total = Object.freeze({ ...total, gastado: total.gastado + maximo, llamadas: total.llamadas + 1 });
      return Object.freeze({ ok: true, id });
    },
    async liquidar(id: string, { costo, duracionMs }: Medida): Promise<void> {
      const reservado = pendientes.get(id);
      if (reservado === undefined) throw new ErrorIa("RESERVA_DESCONOCIDA");
      exigirEnteros(costo, duracionMs);
      if (costo > reservado) cerrado = true;
      const gastado = total.gastado - reservado + costo;
      const duracion = total.duracionMs + duracionMs;
      exigirEnteros(gastado, duracion);
      pendientes.delete(id);
      total = Object.freeze({ ...total, gastado, duracionMs: duracion });
    },
    resumen: (): Resumen => total,
  });
}
