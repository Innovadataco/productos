import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { crearAgente } from "@/agente/agente";
import { crearRegistro } from "@/registro/log";

function montar() {
  const proceso = new EventEmitter();
  const lineas: Array<Record<string, unknown>> = [];
  const oyentesAlAnotar: number[] = [];
  const registro = crearRegistro({
    nivel: "info",
    escribir: (linea) => {
      oyentesAlAnotar.push(proceso.listenerCount("SIGTERM"));
      lineas.push(JSON.parse(linea));
    },
  });
  return { proceso, lineas, oyentesAlAnotar, agente: crearAgente({ registro, proceso }) };
}

const oyentes = (proceso: EventEmitter) => [proceso.listenerCount("SIGTERM"), proceso.listenerCount("SIGINT")];

describe("crearAgente", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("al iniciar escucha las señales antes de anunciar que arrancó", () => {
    const { proceso, lineas, oyentesAlAnotar, agente } = montar();
    void agente.iniciar();
    expect(lineas).toMatchObject([{ nivel: "info", msg: "agente arrancó" }]);
    expect(oyentesAlAnotar).toEqual([1]);
    expect(oyentes(proceso)).toEqual([1, 1]);
  });

  test("mantiene vivo el proceso mientras no llegue una señal y lo suelta al apagar", async () => {
    const { proceso, agente } = montar();
    const fin = agente.iniciar();
    expect(vi.getTimerCount()).toBe(1);
    vi.runOnlyPendingTimers();
    expect(vi.getTimerCount()).toBe(1);
    proceso.emit("SIGTERM");
    await fin;
    expect(vi.getTimerCount()).toBe(0);
  });

  test.each(["SIGTERM", "SIGINT"])("con %s registra el apagado y resuelve 0", async (senal) => {
    const { proceso, lineas, agente } = montar();
    const fin = agente.iniciar();
    proceso.emit(senal);
    await expect(fin).resolves.toBe(0);
    expect(lineas.at(-1)).toMatchObject({ msg: "agente apagado", senal });
    expect(oyentes(proceso)).toEqual([0, 0]);
  });

  function montarConFallo(mensaje: string) {
    const proceso = new EventEmitter();
    const registro = crearRegistro({
      nivel: "info",
      escribir: (linea) => {
        if (JSON.parse(linea).msg === mensaje) throw new Error("registro roto (inventado)");
      },
    });
    return { proceso, agente: crearAgente({ registro, proceso }) };
  }

  test("si no puede anunciar el arranque, rechaza y no deja temporizador ni manejadores", async () => {
    const { proceso, agente } = montarConFallo("agente arrancó");
    await expect(agente.iniciar()).rejects.toThrow("registro roto");
    expect(vi.getTimerCount()).toBe(0);
    expect(oyentes(proceso)).toEqual([0, 0]);
  });

  test("si falla el registro del apagado, igual resuelve 0 y suelta todo", async () => {
    const { proceso, agente } = montarConFallo("agente apagado");
    const avisos = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const fin = agente.iniciar();
    expect(() => proceso.emit("SIGTERM")).not.toThrow();
    // El error es ajeno: se dice que falló y la clase, no su mensaje.
    expect(String(avisos.mock.calls[0]?.[0])).toBe("agente apagado; no se pudo registrar: error no previsto (Error)\n");
    avisos.mockRestore();
    await expect(fin).resolves.toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(oyentes(proceso)).toEqual([0, 0]);
  });

  test("se apaga una sola vez aunque llegue una segunda señal", async () => {
    const { proceso, lineas, agente } = montar();
    const fin = agente.iniciar();
    proceso.emit("SIGTERM");
    proceso.emit("SIGINT");
    proceso.emit("SIGTERM");
    await expect(fin).resolves.toBe(0);
    expect(lineas.map((linea) => linea.msg)).toEqual(["agente arrancó", "agente apagado"]);
  });
});
