/** Lo que el 5b exige a la pieza del permiso (su cliente, la señal y un plazo propio) y el gasto previo. */
import { describe, expect, test } from "vitest";
import { identificar } from "@/conexion-x/identificar";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import { uuid } from "./apoyo/escenario";
import { crearPiezaPermiso } from "@/conexion-x/pieza-permiso";
import { crearContadorMemoria } from "../gasto/apoyo/contador-memoria";
import { HORAS_2, montar } from "./apoyo/montaje";

const nunca = (): Promise<void> => new Promise(() => {});

/** Conectada y con el acceso a punto de vencer: pedir el permiso obliga a renovar, y X no contesta. */
async function colgada() {
  const m = montar({ durante: nunca });
  await m.conectada(1, new Date(m.ahora().getTime() + HORAS_2));
  m.avanzar(HORAS_2 - 1_000);
  return m;
}

describe("la pieza del permiso y la lectura", () => {
  test("declara el cliente de su almacén", () => {
    const m = montar();
    expect(crearPiezaPermiso(m.depsAgente()).clienteId).toBe(m.a.id);
  });

  test("almacén y cifrador de clientes distintos: no se arma", () => {
    const m = montar();
    const d = { ...m.depsAgente(), almacen: m.e.agente(m.b.id) };
    expect(() => crearPiezaPermiso(d)).toThrow(/mismo cliente/);
  });

  test("vencido su plazo devuelve null aunque X no conteste", async () => {
    const m = await colgada();
    const d = m.depsAgente();
    const pieza = crearPiezaPermiso({ ...d, ajustes: { ...d.ajustes, plazoPiezaMs: 20 } });
    expect(await pieza.obtener()).toBeNull();
    expect((await m.fila()).renovacionEnvios).toBe(1);
  });

  test("la señal corta la espera al renovar un rechazado, sin cortar el envío", async () => {
    const m = await colgada();
    const pieza = crearPiezaPermiso(m.depsAgente());
    const control = new AbortController();
    setTimeout(() => control.abort(), 20);
    expect(await pieza.renovar(`${(await m.fila()).id}:1`, control.signal)).toBeNull();
    expect(m.rutas()).toEqual(["token"]);
  });
});

describe("un sobre que no abre", () => {
  test("en el reintento no gasta el envío ni corta sin haber enviado", async () => {
    const m = montar();
    await m.conectada();
    m.avanzar(HORAS_2 - 1_000);
    await m.ag.tomarRenovacion(uuid(1), (await m.fila()).id, 1);
    await m.ag.terminarRenovacion(uuid(1), { clase: "incierta" });
    m.avanzar(AJUSTES_CONEXION.esperaReintentoMs);
    const rota = crearPiezaPermiso({ ...m.depsAgente(), cifrador: { ...m.cifrador, version: 2 } });
    await rota.obtener();
    expect(await m.fila()).toMatchObject({ estado: "vigente", renovacionEnvios: 1, renovacionRechazos: 1 });
    expect(m.simulado.peticiones).toEqual([]);
  });
});

describe("sin gasto previo registrado", () => {
  test("no se llama a X y el estado lo dice", async () => {
    const m = montar();
    await m.identificando(1);
    const gasto = crearContadorMemoria({
      ahora: m.ahora, topeMicroUsd: 22_000_000, limiteDudosoMicroUsd: 500_000, diaDeCiclo: () => 7, gastoPrevio: null,
    });
    await identificar(m.depsIdentificar(gasto.contador));
    expect(m.simulado.peticiones).toHaveLength(0);
    expect(await m.fila()).toMatchObject({ estado: "por_retirar", motivo: "sin_configurar" });
  });
});
