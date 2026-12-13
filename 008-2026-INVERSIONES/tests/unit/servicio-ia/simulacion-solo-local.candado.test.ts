// Candado: SIMULACION nunca va por la nube (decisión 7 del plan; el tope de 60 s más un margen vale solo para la puerta
// local). Tres capas, cada una con su control positivo:
//  1. la corrida diaria y «Analizar» (que sí pueden usar la nube) NO corren un paquete de SIMULACION;
//  2. `corridaDe` no deja correr SIMULACION con solo la nube;
//  3. el código de `correrConPaquete` no toca la configuración de la nube ni `generarSegunConfig`, y filtra la puerta local.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { corridaDe, generarSegunConfig } from "@/ia/config/cableado";
import type { ConfigIaVigente } from "@/ia/config/leer";
import { TAREAS_OBLIGATORIAS } from "@/ia/config/parametros";
import { crearGeneradorFalso } from "@/ia/generador-falso";
import { construirPaquete } from "@/ia/paquete";
import { ESQUEMA_SALIDA_V3 } from "@/ia/prompts/esquema";
import { PROMPTS } from "@/ia/prompts/prompts";
import { correrDiaria, correrUna, type DependenciasCorrida } from "@/servicio-ia/corrida";
import { entradaSimulacion } from "../ia/apoyo/hechos.ficticio";
import { VIGENTE_FICTICIA } from "../ia/config/apoyo/config.ficticio";

const PAQUETE = construirPaquete(entradaSimulacion());
const HOY = new Date(`${PAQUETE.hoy}T00:00:00.000Z`);
const RESPUESTA = { tipo: "RESPONDER", salidaCruda: "{}", modeloDigest: "4613a27c".repeat(8) } as const;
const encendida = (modo: ConfigIaVigente["modo"]): ConfigIaVigente =>
  ({ ...VIGENTE_FICTICIA, modo, analisisDemanda: true, tareas: { ...VIGENTE_FICTICIA.tareas, DIARIO: { activo: true, modeloLocal: "qwen2.5:14b" }, SIMULACION: { activo: true, modeloLocal: "qwen2.5:14b" } } }) as ConfigIaVigente;

describe("1 · lo diario no corre SIMULACION", () => {
  it("las tareas diarias de la corrida son las obligatorias, sin SIMULACION", () => {
    expect([...TAREAS_OBLIGATORIAS]).toEqual(["DIARIO", "REGLAS", "ESCENARIOS"]);
  });

  it("`generarSegunConfig` con un paquete de SIMULACION: APAGADO, aunque la tarea esté activa y el modo traiga la nube", async () => {
    const local = crearGeneradorFalso({ puerta: "local", conducta: RESPUESTA });
    const nube = crearGeneradorFalso({ puerta: "nube", conducta: RESPUESTA });
    const pedido = { paquete: PAQUETE, prompt: { texto: PROMPTS.SIMULACION.texto, version: PROMPTS.SIMULACION.version }, esquemaSalida: ESQUEMA_SALIDA_V3 };
    for (const modo of ["local", "nube", "local-luego-nube"] as const) {
      expect(await generarSegunConfig(encendida(modo), [local, nube], pedido)).toMatchObject({ estado: "APAGADO" });
    }
    expect(local.llamadas()).toHaveLength(0);
    expect(nube.llamadas()).toHaveLength(0);
  });

  it("la corrida diaria y `correrUna` con un paquete de SIMULACION en la exportación: TAREA_INACTIVA y ningún generador", async () => {
    const local = crearGeneradorFalso({ puerta: "local", conducta: RESPUESTA });
    const nube = crearGeneradorFalso({ puerta: "nube", conducta: RESPUESTA });
    const deps: DependenciasCorrida = {
      exportar: vi.fn(async () => ({ paquetes: [PAQUETE], omitidos: [], avisos: [] })),
      generadores: () => [local, nube], digests: () => ["4613a27c".repeat(8)], opciones: () => ({}), yaPublicado: async () => false,
      registrar: async () => undefined, esperar: async () => undefined, registrarLog: () => undefined,
    };
    expect((await correrDiaria(deps, encendida("local-luego-nube"), HOY)).porTipo).toEqual({ SIMULACION: "TAREA_INACTIVA" });
    expect(await correrUna(deps, encendida("local-luego-nube"), "SIMULACION", HOY)).toBe("TAREA_INACTIVA");
    expect(local.llamadas()).toHaveLength(0);
    expect(nube.llamadas()).toHaveLength(0);
  });
});

describe("2 · `corridaDe` de SIMULACION", () => {
  it.each([["local", "LISTA"], ["local-luego-nube", "LISTA"], ["nube", "APAGADO"], ["apagado", "APAGADO"]] as const)("modo %s: %s", (modo, estado) => {
    expect(corridaDe(encendida(modo), "SIMULACION").estado).toBe(estado);
  });

  it("control positivo: DIARIO sí corre con solo la nube (la regla es de SIMULACION, no del modo)", () => {
    expect(corridaDe(encendida("nube"), "DIARIO").estado).toBe("LISTA");
  });

  it("la tarea que falta en la configuración está apagada", () => {
    const base = encendida("local");
    const { SIMULACION: _q, ...resto } = base.tareas;
    expect(corridaDe({ ...base, tareas: resto } as unknown as ConfigIaVigente, "SIMULACION")).toEqual({ estado: "APAGADO", motivo: "TAREA_INACTIVA" });
  });
});

describe("3 · el código de `correrConPaquete`", () => {
  const fuente = readFileSync(path.join(__dirname, "..", "..", "..", "src", "servicio-ia", "corrida-simulacion.ts"), "utf8");
  const cuerpoDe = (texto: string): string => {
    const i = texto.indexOf("export async function correrConPaquete");
    if (i < 0) return "";
    const f = texto.indexOf("\n}\n", i);
    return texto.slice(i, f < 0 ? undefined : f + 3);
  };
  /** La nube, en TODO el archivo (también en un ayudante): ni `generarSegunConfig` ni la configuración o el generador de la nube. */
  const USA_LA_NUBE = /generarSegunConfig|configNubeDe|generadorNube|crearGeneradorNube|generadoresDeConfig|"nube"/;
  const toca = (cuerpo: string, archivo: string = ""): string[] => [
    ...(cuerpo === "" ? ["SIN_FUNCION"] : []),
    ...(USA_LA_NUBE.test(sinComentarios(archivo === "" ? cuerpo : archivo)) ? ["USA_LA_NUBE"] : []),
    ...(/generarConPuertas\(\s*\w+,\s*"local"/.test(cuerpo) ? [] : ["SIN_MODO_LOCAL"]),
    ...(/puerta\s*===\s*"local"/.test(cuerpo) ? [] : ["SIN_FILTRO_LOCAL"]),
  ];
  const sinComentarios = (c: string): string => c.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\w])\/\/.*$/gm, "$1");

  it("solo llama a las puertas con el modo `local` y filtra los generadores de la puerta local", () => {
    expect(toca(cuerpoDe(fuente), fuente)).toEqual([]);
  });

  it("control positivo: el mismo chequeo da rojo si la función usa `generarSegunConfig` o si no filtra la puerta", () => {
    const base = cuerpoDe(fuente);
    expect(toca(base.replace("generarConPuertas(", "generarSegunConfig("))).toContain("USA_LA_NUBE");
    // security B-1: un mutante en un AYUDANTE del archivo (fuera de la función) también da rojo.
    const conAyudante = `${fuente}\nfunction ayudante(): void { void generadoresDeConfig; }\n`;
    expect(toca(cuerpoDe(conAyudante), conAyudante)).toContain("USA_LA_NUBE");
    const conNube = `${fuente}\nconst PUERTA = "nube";\n`;
    expect(toca(cuerpoDe(conNube), conNube)).toContain("USA_LA_NUBE");
    expect(toca(base.replace(/puerta\s*===\s*"local"/g, "true"))).toContain("SIN_FILTRO_LOCAL");
    expect(toca(base.replace(/"local"/g, '"local-luego-nube"'))).toEqual(expect.arrayContaining(["SIN_MODO_LOCAL"]));
    expect(toca("")).toContain("SIN_FUNCION");
  });
});
