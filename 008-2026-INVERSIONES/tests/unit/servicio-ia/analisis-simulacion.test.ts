// SIMULACION en la cola compartida del análisis a demanda (frente C, C3). Condición C4 de PI: SIMULACION comparte con
// «Analizar» el MISMO 1 en curso, 1 en espera y los 2 minutos entre análisis; el interruptor `analisisDemanda` y la
// tarea `SIMULACION.activo` se releen en CADA pedido y antes de arrancar el que espera (así se apaga cuando PI pide el
// Ollama); `estado.ultimo` trae el hash del paquete; el registro no lleva cifras; el tope total es de 60 s más un margen
// (una sola puerta, la local). Reloj, temporizador y corrida son dobles. Datos inventados.
import { describe, expect, it } from "vitest";
import type { ConfigIaVigente } from "@/ia/config/leer";
import { LIMITE_MAX_S } from "@/ia/config/parametros";
import type { PaqueteHechos } from "@/ia/contrato";
import { construirPaquete } from "@/ia/paquete";
import { ESPERA_MINIMA_MS, TOPE_TOTAL_MS, TOPE_TOTAL_SIMULACION_MS, crearAnalisisDemanda, type DependenciasAnalisis } from "@/servicio-ia/analisis";
import type { EstadoTipo } from "@/servicio-ia/corrida";
import { entradaSimulacion } from "../ia/apoyo/hechos.ficticio";
import { VIGENTE_FICTICIA } from "../ia/config/apoyo/config.ficticio";

const T0 = Date.parse("2027-03-17T15:00:00.000Z");
const PAQUETE: PaqueteHechos = construirPaquete(entradaSimulacion());
const OTRO_PAQUETE: PaqueteHechos = construirPaquete({ ...entradaSimulacion(), avisos: ["AVISO_FICTICIO"] });
const ENCENDIDA = {
  ...VIGENTE_FICTICIA, modo: "local", analisisDemanda: true,
  tareas: { ...VIGENTE_FICTICIA.tareas, DIARIO: { activo: true, modeloLocal: "qwen2.5:14b" }, SIMULACION: { activo: true, modeloLocal: "qwen2.5:14b" } },
} as ConfigIaVigente;

interface Corrida {
  readonly tarea: string;
  readonly paquete: PaqueteHechos | undefined;
  terminar(estado?: EstadoTipo): void;
}

function montar(config: ConfigIaVigente | null = ENCENDIDA) {
  let ahora = T0;
  let vigente = config;
  const corridas: Corrida[] = [];
  const lineas: string[] = [];
  const temporizadores: { readonly ms: number; readonly accion: () => void }[] = [];
  const topes: { readonly ms: number; readonly accion: () => void }[] = [];
  const deps: DependenciasAnalisis = {
    leerConfig: async () => vigente,
    correr: (_config, tarea, paquete) =>
      new Promise<EstadoTipo>((resolver) => {
        corridas.push({ tarea, paquete, terminar: (estado = "PUBLICADO") => resolver(estado) });
      }),
    ahora: () => ahora,
    programar: (accion, ms) => void ([TOPE_TOTAL_MS, TOPE_TOTAL_SIMULACION_MS].includes(ms) ? topes : temporizadores).push({ ms, accion }),
    registrar: (m) => void lineas.push(m),
  };
  const analisis = crearAnalisisDemanda(deps);
  const asentar = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };
  return {
    analisis, corridas, lineas, temporizadores, topes, asentar,
    avanzar: (ms: number) => { ahora += ms; },
    cambiarConfig: (c: ConfigIaVigente | null) => { vigente = c; },
  };
}

describe("los dos interruptores de SIMULACION (falla cerrada, releídos en cada pedido)", () => {
  it.each([
    ["sin configuración", null, "APAGADO"],
    ["con `analisisDemanda` apagado", { ...ENCENDIDA, analisisDemanda: false }, "APAGADO"],
    ["con la IA en modo apagado", { ...ENCENDIDA, modo: "apagado" as const }, "APAGADO"],
    ["con la tarea SIMULACION inactiva", { ...ENCENDIDA, tareas: { ...ENCENDIDA.tareas, SIMULACION: { activo: false, modeloLocal: null } } }, "TAREA_INACTIVA"],
    ["con solo la nube (SIMULACION no va por la nube)", { ...ENCENDIDA, modo: "nube" as const }, "TAREA_INACTIVA"],
  ])("%s: %s y no corre nada", async (_nombre, config, motivo) => {
    const m = montar(config as ConfigIaVigente | null);
    expect(await m.analisis.pedirSimulacion(PAQUETE)).toEqual({ ok: false, motivo });
    expect(m.corridas).toHaveLength(0);
    expect(m.lineas).toHaveLength(0);
  });

  it("el interruptor de DIARIO encendido no basta: sin la tarea SIMULACION, nada (la tarea falta en config_ia = apagada)", async () => {
    const { SIMULACION: _quitada, ...sin } = ENCENDIDA.tareas;
    const m = montar({ ...ENCENDIDA, tareas: sin } as unknown as ConfigIaVigente);
    expect(await m.analisis.pedirSimulacion(PAQUETE)).toEqual({ ok: false, motivo: "TAREA_INACTIVA" });
  });

  it("lee la configuración en cada pedido: apagar `analisisDemanda` o la tarea vale sin reiniciar", async () => {
    const m = montar();
    m.cambiarConfig({ ...ENCENDIDA, analisisDemanda: false });
    expect(await m.analisis.pedirSimulacion(PAQUETE)).toEqual({ ok: false, motivo: "APAGADO" });
    m.cambiarConfig(ENCENDIDA);
    expect(await m.analisis.pedirSimulacion(PAQUETE)).toEqual({ ok: true, lugar: "EN_CURSO" });
  });

  it("el primer pedido de SIMULACION corre con su paquete y el estado trae su hash", async () => {
    const m = montar();
    expect(await m.analisis.pedirSimulacion(PAQUETE)).toEqual({ ok: true, lugar: "EN_CURSO" });
    expect(m.corridas.map((c) => [c.tarea, c.paquete])).toEqual([["SIMULACION", PAQUETE]]);
    expect(m.analisis.estado()).toMatchObject({ enCurso: "SIMULACION", hashEnCurso: PAQUETE.hash, enEspera: null, hashEnEspera: null });
  });
});

describe("la cola es la misma que la de «Analizar»: 1 en curso, 1 en espera, 2 minutos", () => {
  it("SIMULACION en curso, DIARIO espera y el tercero (de cualquier tipo) es OCUPADO", async () => {
    const m = montar();
    await m.analisis.pedirSimulacion(PAQUETE);
    expect(await m.analisis.pedir("DIARIO")).toEqual({ ok: true, lugar: "EN_ESPERA" });
    expect(await m.analisis.pedirSimulacion(OTRO_PAQUETE)).toEqual({ ok: false, motivo: "OCUPADO" });
    expect(await m.analisis.pedir("DIARIO")).toEqual({ ok: false, motivo: "OCUPADO" });
    expect(m.corridas).toHaveLength(1);
  });

  it("DIARIO en curso, SIMULACION espera con su hash; el siguiente pedido es OCUPADO", async () => {
    const m = montar();
    await m.analisis.pedir("DIARIO");
    expect(await m.analisis.pedirSimulacion(PAQUETE)).toEqual({ ok: true, lugar: "EN_ESPERA" });
    expect(m.analisis.estado()).toMatchObject({ enCurso: "DIARIO", hashEnCurso: null, enEspera: "SIMULACION", hashEnEspera: PAQUETE.hash });
    expect(await m.analisis.pedirSimulacion(OTRO_PAQUETE)).toEqual({ ok: false, motivo: "OCUPADO" });
  });

  it("después de un análisis (de CUALQUIER tarea), SIMULACION antes de 2 minutos: ESPERA_MINIMA con los segundos", async () => {
    const m = montar();
    await m.analisis.pedir("DIARIO");
    m.avanzar(30_000);
    m.corridas[0]!.terminar();
    await m.asentar();
    m.avanzar(45_000);
    expect(await m.analisis.pedirSimulacion(PAQUETE)).toEqual({ ok: false, motivo: "ESPERA_MINIMA", reintentarEnS: 75 });
    m.avanzar(75_000);
    expect(await m.analisis.pedirSimulacion(PAQUETE)).toEqual({ ok: true, lugar: "EN_CURSO" });
  });

  it("después de SIMULACION, «Analizar» también espera los 2 minutos", async () => {
    const m = montar();
    await m.analisis.pedirSimulacion(PAQUETE);
    m.corridas[0]!.terminar();
    await m.asentar();
    expect(await m.analisis.pedir("DIARIO")).toMatchObject({ ok: false, motivo: "ESPERA_MINIMA" });
    expect(ESPERA_MINIMA_MS).toBe(120_000);
  });

  it("el que espera arranca cuando termina el que corre Y pasan los 2 minutos, con su propio paquete", async () => {
    const m = montar();
    await m.analisis.pedir("DIARIO");
    await m.analisis.pedirSimulacion(PAQUETE);
    m.corridas[0]!.terminar();
    await m.asentar();
    expect(m.corridas).toHaveLength(1);
    expect(m.temporizadores.map((t) => t.ms)).toEqual([ESPERA_MINIMA_MS]);
    m.avanzar(ESPERA_MINIMA_MS);
    m.temporizadores[0]!.accion();
    await m.asentar();
    expect(m.corridas.map((c) => [c.tarea, c.paquete])).toEqual([["DIARIO", undefined], ["SIMULACION", PAQUETE]]);
    expect(m.analisis.estado()).toMatchObject({ enCurso: "SIMULACION", hashEnCurso: PAQUETE.hash, enEspera: null, hashEnEspera: null });
  });
});

describe("la condición C4 de PI: se apaga cuando PI pida el Ollama", () => {
  it.each([
    ["`analisisDemanda`", (c: ConfigIaVigente) => ({ ...c, analisisDemanda: false })],
    ["la tarea SIMULACION", (c: ConfigIaVigente) => ({ ...c, tareas: { ...c.tareas, SIMULACION: { activo: false, modeloLocal: null } } })],
    ["el modo de la IA", (c: ConfigIaVigente) => ({ ...c, modo: "apagado" as const })],
  ])("si mientras SIMULACION espera se apaga %s, NO arranca, queda dicho con su hash y el servicio sigue libre", async (_nombre, apagar) => {
    const m = montar();
    await m.analisis.pedir("DIARIO");
    await m.analisis.pedirSimulacion(PAQUETE);
    m.corridas[0]!.terminar();
    await m.asentar();
    m.cambiarConfig(apagar(ENCENDIDA) as ConfigIaVigente);
    m.avanzar(ESPERA_MINIMA_MS);
    m.temporizadores[0]!.accion();
    await m.asentar();
    expect(m.corridas).toHaveLength(1);
    expect(m.analisis.estado()).toMatchObject({ enCurso: null, enEspera: null, ultimo: { tarea: "SIMULACION", estado: "DESCARTADO", hash: PAQUETE.hash } });
    expect(m.lineas.some((l) => l.includes("tarea=SIMULACION") && l.includes("estado=DESCARTADO"))).toBe(true);
  });
});

describe("`estado.ultimo` y el registro", () => {
  it("el último de SIMULACION trae el hash; el de las demás tareas queda como antes, sin hash", async () => {
    const m = montar();
    await m.analisis.pedirSimulacion(PAQUETE);
    m.corridas[0]!.terminar("RECHAZADO");
    await m.asentar();
    expect(m.analisis.estado().ultimo).toEqual({ tarea: "SIMULACION", estado: "RECHAZADO", hash: PAQUETE.hash });
    m.avanzar(ESPERA_MINIMA_MS);
    await m.analisis.pedir("DIARIO");
    m.corridas[1]!.terminar();
    await m.asentar();
    expect(m.analisis.estado().ultimo).toEqual({ tarea: "DIARIO", estado: "PUBLICADO" });
  });

  it("una línea de registro al terminar, sin cifras del portafolio ni el hash ni el paquete", async () => {
    const m = montar();
    await m.analisis.pedirSimulacion(PAQUETE);
    m.avanzar(4613);
    m.corridas[0]!.terminar("PUBLICADO");
    await m.asentar();
    expect(m.lineas).toHaveLength(1);
    expect(m.lineas[0]).toContain("tarea=SIMULACION");
    expect(m.lineas[0]).toContain("ms=4613");
    expect(m.lineas[0]).toContain("estado=PUBLICADO");
    expect(m.lineas[0]).not.toContain(PAQUETE.hash);
    for (const hecho of PAQUETE.hechos) {
      expect(m.lineas[0]).not.toContain(hecho.presentacion);
      expect(m.lineas[0]).not.toContain(hecho.valor);
    }
    expect(m.lineas[0]).not.toContain(JSON.stringify(PAQUETE.hechos[0]));
  });
});

describe("el tope total de SIMULACION: 60 s más un margen (solo la puerta local)", () => {
  it("es menor que el de «Analizar» (que prueba dos puertas) y cubre el límite máximo por pedido", () => {
    expect(TOPE_TOTAL_SIMULACION_MS).toBeGreaterThan(LIMITE_MAX_S * 1000);
    expect(TOPE_TOTAL_SIMULACION_MS).toBeLessThan(TOPE_TOTAL_MS);
    expect(TOPE_TOTAL_SIMULACION_MS).toBe((LIMITE_MAX_S + 30) * 1000);
  });

  it("programa SIMULACION con su tope y, vencido, libera el «en curso» con TOPE_TOTAL", async () => {
    const m = montar();
    await m.analisis.pedirSimulacion(PAQUETE);
    await m.asentar();
    expect(m.topes.map((t) => t.ms)).toEqual([TOPE_TOTAL_SIMULACION_MS]);
    m.avanzar(TOPE_TOTAL_SIMULACION_MS);
    m.topes[0]!.accion();
    await m.asentar();
    expect(m.analisis.estado()).toMatchObject({ enCurso: null, ultimo: { tarea: "SIMULACION", estado: "ERROR", hash: PAQUETE.hash } });
    expect(m.lineas[0]).toContain("código=TOPE_TOTAL");
  });

  it("DIARIO sigue con el suyo, de dos puertas", async () => {
    const m = montar();
    await m.analisis.pedir("DIARIO");
    await m.asentar();
    expect(m.topes.map((t) => t.ms)).toEqual([TOPE_TOTAL_MS]);
  });
});
