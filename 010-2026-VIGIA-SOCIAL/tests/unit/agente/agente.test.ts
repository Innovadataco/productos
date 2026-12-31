import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { crearAgente } from "@/agente/agente";
import { crearCiclo, type Ciclo } from "@/agente/ciclo";
import { crearRegistro } from "@/registro/log";
import { asentar, crearRelojSimulado } from "./apoyo/reloj-simulado";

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

const GRACIA_MS = 25_000;
const MINUTO = 60_000;

function montarCiclos(ciclos: readonly Ciclo[], graciaMs?: number) {
  const proceso = new EventEmitter();
  const lineas: Array<Record<string, unknown>> = [];
  const registro = crearRegistro({ nivel: "info", escribir: (linea) => lineas.push(JSON.parse(linea)) });
  const agente = crearAgente({ registro, proceso, ciclos, graciaMs });
  const estado: { codigo?: number } = {};
  const iniciar = () => void agente.iniciar().then((codigo) => (estado.codigo = codigo));
  const mensajes = () => lineas.map((linea) => linea.msg);
  return { proceso, lineas, registro, estado, iniciar, mensajes };
}

/** Un ciclo que la prueba termina o rompe a mano. */
function cicloAMano(nombre: string) {
  const visto: { senal?: AbortSignal; acabar?: () => void; romper?: (error: unknown) => void } = {};
  const ciclo: Ciclo = {
    nombre,
    despertar: () => {},
    correr: (senal) =>
      new Promise((acabar, romper) => {
        Object.assign(visto, { senal, acabar, romper });
      }),
  };
  return { ciclo, visto };
}

describe("crearAgente con ciclos", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("tras anunciar el arranque pone todos a la vez con una señal común", () => {
    const a = cicloAMano("leer");
    const b = cicloAMano("borrar");
    const m = montarCiclos([a.ciclo, b.ciclo]);
    m.iniciar();
    expect(a.visto.senal).toBeDefined();
    expect(b.visto.senal).toBe(a.visto.senal);
    expect(a.visto.senal?.aborted).toBe(false);
    expect(m.mensajes()).toEqual(["agente arrancó"]);
  });

  test("si no puede anunciar el arranque, no pone ningún ciclo", async () => {
    const a = cicloAMano("leer");
    const registro = crearRegistro({
      nivel: "info",
      escribir: () => {
        throw new Error("registro roto (inventado)");
      },
    });
    const agente = crearAgente({ registro, proceso: new EventEmitter(), ciclos: [a.ciclo] });
    await expect(agente.iniciar()).rejects.toThrow("registro roto");
    expect(a.visto.senal).toBeUndefined();
  });

  test("un ciclo que nunca termina y otro que siempre lanza no frenan al que borra cada minuto", async () => {
    const simulado = crearRelojSimulado();
    const inicio = simulado.reloj.ahora().getTime();
    const borrados: number[] = [];
    const lineas: string[] = [];
    const registro = crearRegistro({ nivel: "info", escribir: (linea) => lineas.push(linea) });
    const crear = (nombre: string, tarea: () => Promise<void>) =>
      crearCiclo({ nombre, cadaMs: MINUTO, tarea, reloj: simulado.reloj, registro });
    const m = montarCiclos([
      crear("clasificar", () => new Promise<void>(() => {})),
      crear("leer", async () => {
        throw new Error("mensaje-senuelo");
      }),
      crear("borrar", async () => void borrados.push(simulado.reloj.ahora().getTime() - inicio)),
    ]);
    m.iniciar();
    await simulado.avanzar(3 * MINUTO);
    expect(borrados).toEqual([0, MINUTO, 2 * MINUTO, 3 * MINUTO]);
    expect(lineas.join("")).toContain('"ciclo":"leer"');
    expect(lineas.join("")).not.toContain("mensaje-senuelo");

    m.proceso.emit("SIGTERM");
    await vi.advanceTimersByTimeAsync(GRACIA_MS);
    await asentar();
    expect(m.estado.codigo).toBe(0);
    expect(simulado.pendientes()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("al apagar avisa a los ciclos, suelta las señales y espera a TODOS los que están en curso", async () => {
    const a = cicloAMano("leer");
    const b = cicloAMano("borrar");
    const m = montarCiclos([a.ciclo, b.ciclo]);
    m.iniciar();
    m.proceso.emit("SIGTERM");
    expect(a.visto.senal?.aborted).toBe(true);
    expect(oyentes(m.proceso)).toEqual([0, 0]);
    a.visto.acabar?.();
    await vi.advanceTimersByTimeAsync(GRACIA_MS - 1);
    expect(m.estado.codigo).toBeUndefined();
    expect(vi.getTimerCount()).toBe(2); // el latido y la gracia
    expect(m.mensajes()).toEqual(["agente arrancó"]);
    b.visto.acabar?.();
    await asentar();
    expect(m.estado.codigo).toBe(0);
    expect(m.mensajes()).toEqual(["agente arrancó", "agente apagado"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  test.each([
    ["la gracia pedida", 1000, 1000],
    ["la gracia por omisión", undefined, GRACIA_MS],
  ])("con un ciclo colgado sale al vencer %s, no antes, y dice cuál", async (_caso, graciaMs, plazo) => {
    const colgado = cicloAMano("clasificar");
    const bueno = cicloAMano("borrar");
    const m = montarCiclos([colgado.ciclo, bueno.ciclo], graciaMs);
    m.iniciar();
    m.proceso.emit("SIGINT");
    bueno.visto.acabar?.();
    await vi.advanceTimersByTimeAsync(plazo - 1);
    expect(m.estado.codigo).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(m.estado.codigo).toBe(0);
    expect(m.lineas.slice(1)).toMatchObject([
      { nivel: "warn", ciclos: ["clasificar"] },
      { nivel: "info", msg: "agente apagado", senal: "SIGINT" },
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("si un ciclo termina sin que se lo pidan o rechaza, se registra y los demás siguen", async () => {
    const acabado = cicloAMano("leer");
    const roto = cicloAMano("conexiones");
    const vivo = cicloAMano("borrar");
    const m = montarCiclos([acabado.ciclo, roto.ciclo, vivo.ciclo]);
    m.iniciar();
    acabado.visto.acabar?.();
    roto.visto.romper?.(new RangeError("mensaje-senuelo"));
    await asentar();
    expect(m.lineas.slice(1)).toMatchObject([
      { nivel: "error", ciclo: "leer" },
      { nivel: "error", ciclo: "conexiones", error: "error no previsto (RangeError)" },
    ]);
    expect(JSON.stringify(m.lineas)).not.toContain("mensaje-senuelo");
    expect(vivo.visto.senal?.aborted).toBe(false);
    expect(m.estado.codigo).toBeUndefined();
    expect(vi.getTimerCount()).toBe(1);
  });
});
