// Cuenta las consultas que hace una acción sobre un cliente de Prisma propio. Los eventos de consulta llegan DESPUÉS de
// que la consulta terminó (medido en una corrida completa: una medición vio 8 y la siguiente 12, es decir, 10 − 2 y
// 10 + 2: dos eventos de la primera cayeron en la segunda). Contar apenas vuelve la función depende de la carga de la
// máquina; por eso cada medición cierra con una consulta marcada: los eventos salen en orden, y cuando llega el de la
// marca ya llegaron todos los de la medición (la marca no se cuenta). No es una prueba (no termina en .test.ts).
import { PrismaClient } from "@prisma/client";

const ESPERA_MAXIMA_MS = 10_000;
const PASO_MS = 5;

export interface MedidorDeConsultas {
  /** El cliente que hay que pasarle a lo que se mide. */
  readonly cliente: PrismaClient;
  /** Ejecuta `accion` y devuelve cuántas consultas hizo `cliente` (sin la consulta marcada del cierre). */
  readonly medir: (accion: () => Promise<unknown>) => Promise<number>;
  readonly cerrar: () => Promise<void>;
}

export function crearMedidorDeConsultas(): MedidorDeConsultas {
  const cliente = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
  const parametros: string[] = [];
  cliente.$on("query", (e) => { parametros.push(e.params); });
  let marcas = 0;
  const medir = async (accion: () => Promise<unknown>): Promise<number> => {
    parametros.length = 0;
    await accion();
    marcas += 1;
    const marca = `fin-de-la-medicion-${marcas}`;
    await cliente.$queryRaw`SELECT ${marca}::text AS marca`;
    const limite = Date.now() + ESPERA_MAXIMA_MS;
    while (!parametros.some((p) => p.includes(marca))) {
      if (Date.now() > limite) throw new Error("No llegó el evento de la consulta marcada: no se puede cerrar la medición");
      await new Promise((r) => setTimeout(r, PASO_MS));
    }
    return parametros.filter((p) => !p.includes(marca)).length;
  };
  return { cliente, medir, cerrar: () => cliente.$disconnect() };
}
