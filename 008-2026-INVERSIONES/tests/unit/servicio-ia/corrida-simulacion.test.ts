// La corrida a demanda de SIMULACION (frente C, C3): `correrConPaquete` valida el paquete que llega con `leerPaquete`
// (tipo SIMULACION, el `hoy` de Bogotá, la versión de los puntos, YA_PUBLICADO), llama SOLO a la puerta local con el
// esquema de salida de SIMULACION (`esquemaSalidaDe`) y registra el intento. Dobles: sin base ni red. El veredicto del
// validador es un doble (el validador es del frente A): aquí se prueba el camino, no el vocabulario.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfigIaVigente } from "@/ia/config/leer";
import { construirPaquete } from "@/ia/paquete";
import { crearGeneradorFalso, type ConductaFalsa } from "@/ia/generador-falso";
import { ESQUEMA_SALIDA, ESQUEMA_SALIDA_V3 } from "@/ia/prompts/esquema";
import { PROMPTS } from "@/ia/prompts/prompts";
import type { EntradaResumen } from "@/ia/registro/fila";
import { VERSION_VALIDADOR } from "@/ia/validador/codigos";

const veredicto = vi.hoisted(() => ({ actual: null as unknown }));
vi.mock("@/ia/validador/validar", async (original) => ({
  ...(await original<typeof import("@/ia/validador/validar")>()),
  validarSalida: () => veredicto.actual,
}));

import type { DependenciasCorrida } from "@/servicio-ia/corrida";
import { correrConPaquete } from "@/servicio-ia/corrida-simulacion";
import { entradaDiario, entradaSimulacion } from "../ia/apoyo/hechos.ficticio";
import { VIGENTE_FICTICIA } from "../ia/config/apoyo/config.ficticio";

const PAQUETE = construirPaquete(entradaSimulacion());
const HOY = new Date(`${PAQUETE.hoy}T00:00:00.000Z`);
const DIGEST = "4613a27c".repeat(8);
const config = (extra: Partial<ConfigIaVigente> = {}): ConfigIaVigente =>
  ({ ...VIGENTE_FICTICIA, modo: "local", tareas: { ...VIGENTE_FICTICIA.tareas, SIMULACION: { activo: true, modeloLocal: "qwen2.5:14b" } }, ...extra }) as ConfigIaVigente;
const responder: ConductaFalsa = { tipo: "RESPONDER", salidaCruda: JSON.stringify({ frases: [], revisar: [] }), modeloDigest: DIGEST, latenciaMs: 4613 };
const RESUMEN_OK = { ok: true, resumen: { tipo: "SIMULACION", frases: [], revisar: [], texto: "Texto armado por el código.", citados: [], aviso: "aviso", cifrasUsadas: [], fuentes: [], hechosHash: PAQUETE.hash, validadorVersion: VERSION_VALIDADOR } };

function montar(conducta: ConductaFalsa = responder, extra: Partial<DependenciasCorrida> = {}) {
  const local = crearGeneradorFalso({ puerta: "local", conducta });
  const nube = crearGeneradorFalso({ puerta: "nube", conducta: responder });
  const registradas: EntradaResumen[] = [];
  const lineas: string[] = [];
  const deps: DependenciasCorrida = {
    exportar: vi.fn(async () => ({ paquetes: [], omitidos: [], avisos: [] })),
    generadores: vi.fn(() => [local, nube]),
    digests: () => [DIGEST],
    opciones: () => ({ seed: 42 }),
    yaPublicado: vi.fn(async () => false),
    registrar: async (entrada) => void registradas.push(entrada),
    esperar: vi.fn(async () => undefined),
    registrarLog: (m) => void lineas.push(m),
    ...extra,
  };
  return { deps, local, nube, registradas, lineas };
}

beforeEach(() => { veredicto.actual = RESUMEN_OK; });

describe("correrConPaquete · el camino feliz", () => {
  it("PUBLICADO: genera por la local con el esquema y el prompt de SIMULACION, valida y registra el paquete", async () => {
    const m = montar();
    expect(await correrConPaquete(m.deps, config(), PAQUETE, HOY)).toBe("PUBLICADO");
    expect(m.local.llamadas()).toHaveLength(1);
    const pedido = m.local.llamadas()[0]!;
    expect(pedido.esquemaSalida).toEqual(ESQUEMA_SALIDA_V3);
    expect(pedido.esquemaSalida).not.toEqual(ESQUEMA_SALIDA);
    expect(pedido.prompt.version).toBe(PROMPTS.SIMULACION.version);
    expect(pedido.limiteMs).toBe(VIGENTE_FICTICIA.limiteSegundos * 1000);
    expect(m.registradas).toHaveLength(1);
    expect(m.registradas[0]).toMatchObject({ estado: "PUBLICADO", paquete: PAQUETE, validadorVersion: VERSION_VALIDADOR, opciones: { seed: 42 }, prompt: { version: PROMPTS.SIMULACION.version, hash: PROMPTS.SIMULACION.hash } });
  });

  it("no lee los hechos del día: el paquete llega hecho (la app lo armó)", async () => {
    const m = montar();
    await correrConPaquete(m.deps, config(), PAQUETE, HOY);
    expect(m.deps.exportar).not.toHaveBeenCalled();
  });

  it("RECHAZADO: queda registrado con los códigos del validador y no se publica", async () => {
    veredicto.actual = { ok: false, motivos: ["ATRIBUCION"], hallazgos: [] };
    const m = montar();
    expect(await correrConPaquete(m.deps, config(), PAQUETE, HOY)).toBe("RECHAZADO");
    expect(m.registradas[0]).toMatchObject({ estado: "RECHAZADO", motivos: ["ATRIBUCION"] });
  });

  it("FALLIDO: con el modelo caído, un solo intento, sin reintentos ni pausas (quien hizo clic no espera minutos)", async () => {
    const m = montar({ tipo: "FALLAR", motivo: "MODELO_NO_DISPONIBLE", detalle: "CONEXION_RECHAZADA" });
    expect(await correrConPaquete(m.deps, config(), PAQUETE, HOY)).toBe("FALLIDO");
    expect(m.local.llamadas()).toHaveLength(1);
    expect(m.deps.esperar).not.toHaveBeenCalled();
    expect(m.registradas.map((r) => r.estado)).toEqual(["FALLIDO"]);
  });
});

describe("correrConPaquete · SIMULACION nunca va por la nube", () => {
  it("con `local-luego-nube` y la local caída, la nube NO se llama", async () => {
    const m = montar({ tipo: "FALLAR", motivo: "MODELO_NO_DISPONIBLE" });
    await correrConPaquete(m.deps, config({ modo: "local-luego-nube" }), PAQUETE, HOY);
    expect(m.nube.llamadas()).toHaveLength(0);
  });

  it("con la local en el tiempo, tampoco: la nube no recibe nunca el paquete", async () => {
    const m = montar({ tipo: "FALLAR", motivo: "TIEMPO_AGOTADO" });
    await correrConPaquete(m.deps, config({ modo: "local-luego-nube" }), PAQUETE, HOY);
    expect(m.nube.llamadas()).toHaveLength(0);
  });

  it("con solo la nube (`nube`): TAREA_INACTIVA, sin llamar a nadie", async () => {
    const m = montar();
    expect(await correrConPaquete(m.deps, config({ modo: "nube" }), PAQUETE, HOY)).toBe("TAREA_INACTIVA");
    expect(m.local.llamadas()).toHaveLength(0);
    expect(m.nube.llamadas()).toHaveLength(0);
    expect(m.registradas).toHaveLength(0);
  });

  it("si solo hay un generador de la nube, no corre (sin puerta local no hay modelo)", async () => {
    const m = montar();
    const sinLocal = montar(responder, { generadores: () => [m.nube] });
    expect(await correrConPaquete(sinLocal.deps, config(), PAQUETE, HOY)).toBe("FALLIDO");
    expect(m.nube.llamadas()).toHaveLength(0);
  });
});

describe("correrConPaquete · la validación del paquete que llega", () => {
  it("un paquete adulterado (el hash no coincide) no corre: OMITIDO, sin modelo ni registro", async () => {
    const m = montar();
    const adulterado = { ...JSON.parse(JSON.stringify(PAQUETE)), hash: "0".repeat(64) };
    expect(await correrConPaquete(m.deps, config(), adulterado, HOY)).toBe("OMITIDO");
    expect(m.local.llamadas()).toHaveLength(0);
    expect(m.registradas).toHaveLength(0);
  });

  it("un hecho cambiado a mano (con el hash de antes): OMITIDO", async () => {
    const m = montar();
    const copia = JSON.parse(JSON.stringify(PAQUETE)) as { hechos: { valor: string }[] };
    copia.hechos[1]!.valor = "99.9";
    expect(await correrConPaquete(m.deps, config(), copia, HOY)).toBe("OMITIDO");
    expect(m.local.llamadas()).toHaveLength(0);
  });

  it("un paquete de otro tipo (DIARIO): OMITIDO; SIMULACION es el único que entra por aquí", async () => {
    const m = montar();
    expect(await correrConPaquete(m.deps, config(), construirPaquete(entradaDiario()), HOY)).toBe("OMITIDO");
    expect(m.local.llamadas()).toHaveLength(0);
  });

  it("un paquete de otro día de Bogotá: OMITIDO (no se explica con la foto de ayer)", async () => {
    const m = montar();
    expect(await correrConPaquete(m.deps, config(), PAQUETE, new Date(HOY.getTime() + 86_400_000))).toBe("OMITIDO");
    expect(m.local.llamadas()).toHaveLength(0);
  });

  it("otra versión de los puntos: OMITIDO", async () => {
    const m = montar();
    const otro = construirPaquete({ ...entradaSimulacion(), versionesCalculo: { puntos: "puntos-v0" } });
    expect(await correrConPaquete(m.deps, config(), otro, HOY)).toBe("OMITIDO");
    expect(m.local.llamadas()).toHaveLength(0);
  });

  it("basura (null, texto, arreglo): OMITIDO, sin lanzar", async () => {
    const m = montar();
    for (const basura of [null, undefined, "paquete", [], 7]) expect(await correrConPaquete(m.deps, config(), basura, HOY)).toBe("OMITIDO");
    expect(m.local.llamadas()).toHaveLength(0);
  });

  it("YA_PUBLICADO: los mismos hechos con el mismo prompt y modelo no vuelven a llamar al modelo ni duplican", async () => {
    const m = montar(responder, { yaPublicado: vi.fn(async () => true) });
    expect(await correrConPaquete(m.deps, config(), PAQUETE, HOY)).toBe("YA_PUBLICADO");
    expect(m.deps.yaPublicado).toHaveBeenCalledWith({ tipo: "SIMULACION", fechaNegocio: PAQUETE.hoy, hechosHash: PAQUETE.hash, promptHash: PROMPTS.SIMULACION.hash, modeloDigest: DIGEST });
    expect(m.local.llamadas()).toHaveLength(0);
    expect(m.registradas).toHaveLength(0);
  });
});

describe("correrConPaquete · los interruptores", () => {
  it.each([["sin configuración", null], ["con el modo apagado", { modo: "apagado" as const }]])("%s: APAGADO", async (_n, extra) => {
    const m = montar();
    expect(await correrConPaquete(m.deps, extra === null ? null : config(extra), PAQUETE, HOY)).toBe("APAGADO");
    expect(m.local.llamadas()).toHaveLength(0);
  });

  it("con la tarea SIMULACION inactiva: TAREA_INACTIVA", async () => {
    const m = montar();
    const c = config({ tareas: { ...config().tareas, SIMULACION: { activo: false, modeloLocal: null } } });
    expect(await correrConPaquete(m.deps, c, PAQUETE, HOY)).toBe("TAREA_INACTIVA");
    expect(m.local.llamadas()).toHaveLength(0);
  });

  it("un error del registro queda como ERROR con su código en el log, sin el mensaje", async () => {
    const m = montar(responder, { registrar: async () => { throw Object.assign(new Error("fila con 42.5"), { codigo: "BASE_RECHAZADA" }); } });
    expect(await correrConPaquete(m.deps, config(), PAQUETE, HOY)).toBe("ERROR");
    expect(m.lineas.join("\n")).toContain("BASE_RECHAZADA");
    expect(m.lineas.join("\n")).not.toContain("42.5");
  });
});
