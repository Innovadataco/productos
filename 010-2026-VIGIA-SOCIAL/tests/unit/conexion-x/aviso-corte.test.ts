/** Si la base confirma un corte y se pierde la respuesta, el aviso sale igual: la cola lo lee en la fila. */
import { describe, expect, test } from "vitest";
import { retirarPendientes } from "@/conexion-x/retirar-pendientes";
import { crearPiezaPermiso } from "@/conexion-x/pieza-permiso";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import { uuid } from "./apoyo/escenario";
import { HORAS_2, montar, type Montaje } from "./apoyo/montaje";

const AVISO = "se retira un permiso que el agente cortó por una renovación sin resolver";
const noRetira = { estado: 400 };
const avisos = (m: Montaje) => m.lineas.map((l) => JSON.parse(l)).filter((l) => l.msg === AVISO);

/** La operación queda escrita y la respuesta no llega. */
const sinRespuesta = <A extends unknown[], R>(operacion: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => {
  await operacion(...a);
  throw new Error("conexión perdida");
};

describe("un corte cuya respuesta se perdió", () => {
  test("al terminar la renovación: la cola lo avisa en el primer intento, una sola vez", async () => {
    const m = montar({ guion: [{ corte: "ECONNRESET" }, { corte: "ECONNRESET" }, noRetira, noRetira, noRetira, noRetira] });
    await m.conectada();
    m.avanzar(HORAS_2 - 1_000);
    const almacen = { ...m.ag, terminarRenovacion: sinRespuesta(m.ag.terminarRenovacion) };
    await crearPiezaPermiso(m.depsAgente(almacen)).obtener();
    m.avanzar(AJUSTES_CONEXION.esperaReintentoMs);
    await crearPiezaPermiso(m.depsAgente(almacen)).obtener();
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "renovacion_incierta" });
    expect(m.lineas.join("")).not.toContain("se cortó una conexión");
    await retirarPendientes(m.depsAgente());
    m.avanzar(AJUSTES_CONEXION.esperaRetiroMinMs);
    await retirarPendientes(m.depsAgente());
    expect((await m.fila()).intentos).toBe(2);
    expect(avisos(m)).toEqual([
      expect.objectContaining({ nivel: "warn", autorizacion: uuid(1), motivo: "renovacion_incierta" }),
    ]);
    expect(JSON.stringify(avisos(m))).not.toContain("senuelo");
  });

  test("al tomar la renovación: igual", async () => {
    const m = montar({ guion: [noRetira, noRetira] });
    const id = await m.conectada();
    // Dos envíos que nadie terminó.
    for (const n of [1, 2]) {
      expect(await m.ag.tomarRenovacion(uuid(n + 10), id, 1)).not.toBeNull();
      m.avanzar(AJUSTES_CONEXION.turnoMs);
    }
    await expect(sinRespuesta(m.ag.tomarRenovacion)(uuid(13), id, 1)).rejects.toThrow("conexión perdida");
    await retirarPendientes(m.depsAgente());
    expect(avisos(m)).toHaveLength(1);
  });

  test("un retiro que pidió una persona no lo lleva", async () => {
    const m = montar({ guion: [noRetira, noRetira] });
    await m.wa.pedirRetiro(await m.conectada(), "pedido");
    await retirarPendientes(m.depsAgente());
    expect(avisos(m)).toEqual([]);
  });
});
