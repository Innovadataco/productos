/**
 * El peor caso de lo que puede estar en vuelo al apagar: se corre el caso de uso de verdad y se suma, por cada
 * petición, espera y operación contra la base, lo más que puede tardar.
 */
import { expect, test } from "vitest";
import { PLAZO_PENDIENTE_MS } from "@/agente/agente";
import { identificar } from "@/conexion-x/identificar";
import { ajustesOAuth } from "@/conexion-x/comun";
import { retirarPendientes } from "@/conexion-x/retirar-pendientes";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import { LIMITES_DE_CONEXION } from "@/db/prisma";
import type { ContadorCiclo } from "@/gasto/ciclo";
import { AJUSTES_X, resolverAjustes } from "@/x/parametros";
import { caido, montar, revocado, type Montaje } from "../conexion-x/apoyo/montaje";

const CONSULTA_MS = Number(LIMITES_DE_CONEXION.vs010_agente.socket_timeout) * 1_000;
/** X pide esperar lo más que se le concede antes de rendirse. */
const ocupado = { estado: 503, cabeceras: { "retry-after": String(ajustesOAuth().esperaMaximaMs! / 1_000) } };
const quien = { cuerpo: { data: { id: "1234567890", username: "cuenta_inventada", name: "Cuenta" } } };

function cronometro(m: Montaje, plazoMs: number) {
  let total = 0;
  const alCortar = new AbortController();
  const sumar = <A extends unknown[], R>(ms: number, f: (...a: A) => R) => (...a: A): R => {
    total += ms;
    return f(...a);
  };
  const base = <A extends unknown[], R>(f: (...a: A) => R) => sumar(CONSULTA_MS, f);
  const x = {
    ...m.x,
    esperar: async (ms: number) => void (total += ms),
    fetch: sumar(plazoMs, (...a: Parameters<typeof globalThis.fetch>) => {
      alCortar.abort();
      return m.x.fetch(...a);
    }),
  };
  const almacen = Object.fromEntries(
    Object.entries(m.ag).map(([n, f]) => [n, typeof f === "function" ? base(f as (...a: unknown[]) => unknown) : f]),
  ) as unknown as Montaje["ag"];
  const contador: ContadorCiclo & { clienteId: string } = {
    ...m.gasto.contador,
    clienteId: m.a.id,
    previoDelCiclo: base(m.gasto.contador.previoDelCiclo),
    para: (modo) => {
      const de = m.gasto.contador.para(modo);
      return {
        negadaPor: de.negadaPor,
        reservar: base(async (peor, clase) => {
          const r = await de.reservar(peor, clase);
          return r && { confirmar: base(r.confirmar), liberar: base(r.liberar), darPorGastado: base(r.darPorGastado) };
        }),
      };
    },
  };
  return { x, almacen, contador, senal: alCortar.signal, total: () => total };
}

async function peorRetiro(): Promise<number> {
  const m = montar({ guion: [ocupado, ocupado, revocado, ocupado, ocupado, revocado, caido] });
  await m.wa.pedirRetiro(await m.conectada(), "pedido");
  const c = cronometro(m, resolverAjustes(ajustesOAuth()).plazoMs);
  await retirarPendientes({ ...m.depsAgente(c.almacen), x: c.x, contador: c.contador }, c.senal);
  expect(m.rutas()).toHaveLength(7);
  expect((await m.fila()).estado).toBe("cerrada");
  return c.total();
}

async function peorIdentificar(): Promise<number> {
  const m = montar({ guion: [quien] });
  await m.identificando();
  const c = cronometro(m, AJUSTES_X.plazoMs);
  let fallos = 3;
  const guardarCuenta: typeof c.almacen.guardarCuenta = async (turno, cuenta) => {
    const r = c.almacen.guardarCuenta(turno, cuenta);
    if (fallos-- > 0) throw new Error("base caída");
    return r;
  };
  await identificar({ ...m.depsIdentificar(), almacen: { ...c.almacen, guardarCuenta }, x: c.x, contador: c.contador });
  expect((await m.fila()).estado).toBe("por_confirmar");
  return c.total();
}

test("el peor caso de una llamada en curso cabe en el plazo de lo pendiente y en el turno", async () => {
  const [retiro, identificacion] = [await peorRetiro(), await peorIdentificar()];
  expect({ retiro, identificacion }).toEqual({ retiro: 208_000, identificacion: 201_000 });
  const peor = Math.max(retiro, identificacion);
  expect(peor).toBeLessThanOrEqual(PLAZO_PENDIENTE_MS);
  expect(PLAZO_PENDIENTE_MS).toBeLessThan(AJUSTES_CONEXION.turnoMs);
});
