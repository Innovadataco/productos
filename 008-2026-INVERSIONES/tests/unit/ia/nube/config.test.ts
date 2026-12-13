/**
 * La configuración de la puerta nube: la llave sale de UNA variable propia y de nada más. Sin llave la puerta queda
 * apagada. Sin tope ni control de gasto (D-032). La llave nunca se ve: ni en JSON, ni en texto, ni en `inspect`, ni en
 * `console`, ni en las claves del objeto.
 */
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CODIGOS_APAGADO_NUBE, LlaveNube, MAX_LARGO_LLAVE_NUBE, VARIABLE_LLAVE_NUBE, configNubeDesde, type ConfigNube } from "@/ia/nube/config";
import { LLAVE_FICTICIA, OTRA_LLAVE_FICTICIA } from "./apoyo/datos.ficticio";

const AJUSTES = { modelo: "claude-opus-5-5", esfuerzo: "low" } as const;
const configDe = (llave: string | undefined): ConfigNube => configNubeDesde({ [VARIABLE_LLAVE_NUBE]: llave }, AJUSTES);

function lista(config: ConfigNube): Extract<ConfigNube, { lista: true }> {
  if (!config.lista) throw new Error(`no quedó lista: ${config.detalle}`);
  return config;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("nombres y listas cerradas", () => {
  it("la variable de la llave y los códigos de apagado (sin tope)", () => {
    expect(VARIABLE_LLAVE_NUBE).toBe("INV_IA_NUBE_LLAVE");
    expect([...CODIGOS_APAGADO_NUBE]).toEqual(["SIN_LLAVE", "LLAVE_INVALIDA", "CLIENTE_NO_CONSTRUIDO", "AJUSTES_INVALIDOS"]);
    expect(Object.isFrozen(CODIGOS_APAGADO_NUBE)).toBe(true);
    expect(MAX_LARGO_LLAVE_NUBE).toBe(256);
  });
});

describe("configNubeDesde · la llave", () => {
  it.each([undefined, ""])("sin llave (%j) queda apagada con SIN_LLAVE", (llave) => {
    expect(configDe(llave)).toEqual({ lista: false, detalle: "SIN_LLAVE" });
  });

  it.each([
    ["con un espacio", "llave ficticia"],
    ["con un salto de línea al final", `${LLAVE_FICTICIA}\n`],
    ["con un tab", `\t${LLAVE_FICTICIA}`],
    ["con un carácter fuera de ASCII", "llave-ficticia-ñ"],
    ["demasiado larga", "a".repeat(MAX_LARGO_LLAVE_NUBE + 1)],
  ])("una llave %s queda apagada con LLAVE_INVALIDA (no se recorta ni se corrige)", (_caso, llave) => {
    expect(configDe(llave)).toEqual({ lista: false, detalle: "LLAVE_INVALIDA" });
  });

  it("una llave del largo máximo se acepta", () => {
    expect(configDe("a".repeat(MAX_LARGO_LLAVE_NUBE)).lista).toBe(true);
  });

  it("la llave del entorno de Anthropic NO enciende la puerta: solo cuenta la variable propia", () => {
    expect(configNubeDesde({ ANTHROPIC_API_KEY: OTRA_LLAVE_FICTICIA, ANTHROPIC_AUTH_TOKEN: OTRA_LLAVE_FICTICIA }, AJUSTES)).toEqual({ lista: false, detalle: "SIN_LLAVE" });
  });

  it("lee exactamente la variable de la llave, y nada más del entorno", () => {
    const leidas: string[] = [];
    const espia = new Proxy({ [VARIABLE_LLAVE_NUBE]: LLAVE_FICTICIA } as Record<string, string | undefined>, {
      get(objetivo, clave, receptor) {
        leidas.push(String(clave));
        return Reflect.get(objetivo, clave, receptor) as unknown;
      },
    });
    configNubeDesde(espia, AJUSTES);
    expect([...new Set(leidas)]).toEqual([VARIABLE_LLAVE_NUBE]);
  });
});

describe("configNubeDesde · lista con la llave, el modelo y el esfuerzo (sin tope)", () => {
  it("la configuración lista lleva la llave envuelta, el modelo y el esfuerzo, congelada", () => {
    const config = lista(configDe(LLAVE_FICTICIA));
    expect(Object.keys(config).sort()).toEqual(["esfuerzo", "lista", "llave", "modelo"]);
    expect(LlaveNube.es(config.llave)).toBe(true);
    expect(config.llave.revelar()).toBe(LLAVE_FICTICIA);
    expect(Object.isFrozen(config)).toBe(true);
  });

  it("un modelo o un esfuerzo que no son de la lista apagan la puerta con AJUSTES_INVALIDOS", () => {
    const entorno = { [VARIABLE_LLAVE_NUBE]: LLAVE_FICTICIA };
    expect(configNubeDesde(entorno, { modelo: "claude-x", esfuerzo: "low" } as never)).toEqual({ lista: false, detalle: "AJUSTES_INVALIDOS" });
    expect(configNubeDesde(entorno, { modelo: "claude-opus-5-5", esfuerzo: "high" } as never)).toEqual({ lista: false, detalle: "AJUSTES_INVALIDOS" });
  });
});

describe("LlaveNube · la llave nunca se ve", () => {
  it("ni en JSON, ni en texto, ni en inspect, ni en las claves, ni en un clon estructurado", () => {
    const config = lista(configDe(LLAVE_FICTICIA));
    const vistas = [
      JSON.stringify({ ...config }),
      JSON.stringify({ envuelta: config.llave }),
      String(config.llave),
      `${config.llave}`,
      inspect(config, { depth: 10, showHidden: true }),
      inspect(config.llave, { depth: 10, showHidden: true }),
      Object.keys(config.llave).join(","),
      Object.getOwnPropertyNames(config.llave).join(","),
      inspect(structuredClone(config), { depth: 10, showHidden: true }),
    ];
    for (const vista of vistas) expect(vista).not.toContain(LLAVE_FICTICIA);
    expect(String(config.llave)).toBe("[LLAVE_OCULTA]");
    expect(JSON.stringify(config.llave)).toBe('"[LLAVE_OCULTA]"');
  });

  it("console.log de la configuración tampoco la muestra", () => {
    const escritos: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...partes: unknown[]) => {
      escritos.push(partes.map((p) => inspect(p, { depth: 10 })).join(" "));
    });
    console.log(lista(configDe(LLAVE_FICTICIA)));
    expect(escritos.join("\n")).not.toContain(LLAVE_FICTICIA);
    expect(escritos.join("\n")).toContain("[LLAVE_OCULTA]");
  });

  it("una imitación no es una LlaveNube (la marca es un campo privado)", () => {
    const imitacion = { revelar: () => LLAVE_FICTICIA, toString: () => "[LLAVE_OCULTA]" };
    expect(LlaveNube.es(imitacion)).toBe(false);
    expect(LlaveNube.es(null)).toBe(false);
    expect(LlaveNube.es(LLAVE_FICTICIA)).toBe(false);
    expect(LlaveNube.es(Object.create(LlaveNube.prototype))).toBe(false);
  });

  it("desdeTexto valida igual que la configuración", () => {
    expect(LlaveNube.desdeTexto(LLAVE_FICTICIA)?.revelar()).toBe(LLAVE_FICTICIA);
    expect(LlaveNube.desdeTexto("")).toBeNull();
    expect(LlaveNube.desdeTexto("llave ficticia")).toBeNull();
  });
});
