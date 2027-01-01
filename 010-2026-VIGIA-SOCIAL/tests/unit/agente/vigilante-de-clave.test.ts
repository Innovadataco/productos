/** El vigilante: entrega solo las claves comprobadas y escribe la línea que lee el vigía externo. */
import { randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import { crearVigilanteDeClave } from "@/agente/vigilante-de-clave";
import { sellarComprobacion } from "@/cifrado/comprobacion";
import type { Llavero } from "@/cifrado/llavero";
import { crearRegistro } from "@/registro/log";
import { asentar, crearRelojSimulado } from "./apoyo/reloj-simulado";

const MIN = 60_000;
const HORA = 60 * MIN;
const CLAVES = { v1: randomBytes(32), v2: randomBytes(32) };
const llaveroDe = (...versiones: Array<keyof typeof CLAVES>): Llavero => ({
  activa: versiones[0] ?? "", claves: new Map(versiones.map((v) => [v, CLAVES[v]])),
});
const filaDe = (version: string, clave = CLAVES[version as "v1"]) => ({
  version, sobre: sellarComprobacion(version, { activa: version, claves: new Map([[version, clave]]) }) as unknown,
});

function montar(cargadas = llaveroDe("v1"), filas = [filaDe("v1")]) {
  const simulado = crearRelojSimulado();
  const lineas: Array<Record<string, unknown>> = [];
  let tabla = filas;
  let falla: "lanza" | "cuelga" | Error | null = null;
  let lecturas = 0;
  const vigilante = crearVigilanteDeClave({
    llavero: cargadas,
    leer: () => {
      lecturas += 1;
      if (falla === "cuelga") return new Promise(() => {});
      if (!falla) return Promise.resolve(tabla);
      return Promise.reject(falla === "lanza" ? new TypeError("base caída") : falla);
    },
    reloj: simulado.reloj,
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
  });
  const claves = () => [...vigilante.llavero().claves.keys()];
  const ultima = () => lineas.at(-1)!;
  return {
    vigilante, simulado, lineas, claves, ultima,
    lecturas: () => lecturas,
    poner: (nueva: typeof filas) => void (tabla = nueva),
    fallar: (como: typeof falla) => void (falla = como),
  };
}

const LINEA = "estado de la clave maestra";

describe("lo que entrega", () => {
  test("nada antes de la primera mirada; después, la comprobada", async () => {
    const m = montar();
    expect(m.claves()).toEqual([]);
    await m.vigilante.mirar();
    expect(m.claves()).toEqual(["v1"]);
    expect(m.ultima()).toMatchObject({ nivel: "info", msg: LINEA, comprobadas: ["v1"], sinComprobar: [] });
  });

  test.each([
    ["falta_comprobacion", []],
    ["no_abre", [filaDe("v1", randomBytes(32))]],
  ])("%s: la deja fuera y lo dice como error", async (motivo, filas) => {
    const m = montar(llaveroDe("v1"), filas);
    await m.vigilante.mirar();
    expect(m.claves()).toEqual([]);
    expect(m.ultima()).toMatchObject({
      nivel: "error", comprobadas: [], sinComprobar: [{ version: "v1", motivo }],
    });
  });

  test("con dos versiones, cada una por su cuenta; y falta_clave para la que no está cargada", async () => {
    const m = montar(llaveroDe("v1"), [filaDe("v1"), filaDe("v2")]);
    await m.vigilante.mirar();
    expect(m.claves()).toEqual(["v1"]);
    expect(m.ultima()).toMatchObject({
      nivel: "error", comprobadas: ["v1"], sinComprobar: [{ version: "v2", motivo: "falta_clave" }],
    });
    const otra = montar(llaveroDe("v1", "v2"), [filaDe("v2")]);
    await otra.vigilante.mirar();
    expect(otra.claves()).toEqual(["v2"]);
  });

  test.each([
    ["con comprobaciones", [filaDe("v1")], [{ version: "v1", motivo: "falta_clave" }]],
    ["sin ninguna", [], [{ version: null, motivo: "falta_clave" }]],
  ])("sin ninguna clave cargada también se anuncia (%s)", async (_, filas, sinComprobar) => {
    const m = montar(llaveroDe(), filas);
    await m.vigilante.mirar();
    expect(m.ultima()).toMatchObject({ nivel: "error", comprobadas: [], sinComprobar });
  });

  test("la línea no lleva claves ni sobres", async () => {
    const filas = [filaDe("v1")];
    const m = montar(llaveroDe("v1"), filas);
    await m.vigilante.mirar();
    const texto = JSON.stringify(m.lineas);
    expect(texto).not.toContain((filas[0]!.sobre as { ct: string }).ct);
    expect(texto).not.toContain(CLAVES.v1.toString("base64"));
  });
});

describe("cuándo vuelve a mirar", () => {
  test("la que falta, cada minuto y sin reiniciar; la línea solo cuando cambia", async () => {
    const m = montar(llaveroDe("v1"), []);
    await m.vigilante.mirar();
    m.simulado.saltar(MIN);
    await m.vigilante.mirar();
    expect([m.lecturas(), m.lineas.length]).toEqual([2, 1]);
    m.poner([filaDe("v1")]);
    m.simulado.saltar(MIN);
    await m.vigilante.mirar();
    expect(m.claves()).toEqual(["v1"]);
    expect(m.lineas).toHaveLength(2);
  });

  test("la comprobada no se repite hasta la hora; cada hora, la línea", async () => {
    const m = montar();
    await m.vigilante.mirar();
    m.simulado.saltar(HORA - MIN);
    await m.vigilante.mirar();
    expect([m.lecturas(), m.lineas.length]).toEqual([1, 1]);
    m.simulado.saltar(MIN);
    await m.vigilante.mirar();
    expect([m.lecturas(), m.lineas.length]).toEqual([2, 2]);
  });

  test("si el reloj retrocede, no se queda sin línea", async () => {
    const m = montar();
    await m.vigilante.mirar();
    m.simulado.saltar(-10 * HORA);
    await m.vigilante.mirar();
    expect(m.lineas).toHaveLength(2);
  });

  test("una que deja de abrir sale de uso y al volver estrena tanda", async () => {
    const m = montar();
    await m.vigilante.mirar();
    const primera = m.vigilante.llavero().tandas.get("v1");
    m.poner([filaDe("v1", randomBytes(32))]);
    m.simulado.saltar(HORA);
    await m.vigilante.mirar();
    expect(m.claves()).toEqual([]);
    expect(m.ultima()).toMatchObject({ sinComprobar: [{ version: "v1", motivo: "no_abre" }] });
    m.poner([filaDe("v1")]);
    m.simulado.saltar(MIN);
    await m.vigilante.mirar();
    expect(m.vigilante.llavero().tandas.get("v1")).not.toBe(primera);
  });
});

test("la revisión de cada hora conserva la tanda de la que sigue comprobada", async () => {
  const m = montar();
  await m.vigilante.mirar();
  const primera = m.vigilante.llavero().tandas.get("v1");
  m.simulado.saltar(HORA);
  await m.vigilante.mirar();
  expect(m.lecturas()).toBe(2);
  expect(m.vigilante.llavero().tandas.get("v1")).toBe(primera);
});

describe("si la base falla", () => {
  test("motivo propio, no se usa la clave y se reintenta al minuto", async () => {
    const m = montar();
    m.fallar("lanza");
    await m.vigilante.mirar();
    expect(m.claves()).toEqual([]);
    expect(m.ultima()).toMatchObject({ nivel: "error", sinComprobar: [{ version: "v1", motivo: "falla_la_base" }] });
    m.fallar(null);
    m.simulado.saltar(MIN);
    await m.vigilante.mirar();
    expect(m.claves()).toEqual(["v1"]);
  });

  test("la línea dice la causa, sin el mensaje ni la dirección, y la quita al volver", async () => {
    const m = montar();
    const error = Object.assign(new TypeError("postgresql://usuario:inventada@base:5432/vs"), { code: "P1001" });
    m.fallar(error);
    await m.vigilante.mirar();
    expect(m.ultima()).toMatchObject({
      nivel: "error", comprobadas: [], sinComprobar: [{ version: "v1", motivo: "falla_la_base" }],
      causa: "error no previsto (TypeError, P1001)",
    });
    expect(JSON.stringify(m.lineas)).not.toContain("inventada");
    m.fallar(null);
    m.simulado.saltar(MIN);
    await m.vigilante.mirar();
    expect(m.ultima()).not.toHaveProperty("causa");
  });

  test("colgada no cuelga el arranque: vence su plazo", async () => {
    const m = montar();
    m.fallar("cuelga");
    let lista = false;
    const mirada = m.vigilante.mirar().then(() => void (lista = true));
    await asentar();
    expect(lista).toBe(false);
    await m.simulado.avanzar(15_000);
    await mirada;
    expect(m.ultima()).toMatchObject({
      sinComprobar: [{ version: "v1", motivo: "falla_la_base" }], causa: "sin respuesta en 10 s",
    });
  });

  test("un registro que lanza no tumba nada", async () => {
    const vigilante = crearVigilanteDeClave({
      llavero: llaveroDe("v1"),
      leer: async () => [filaDe("v1")],
      reloj: crearRelojSimulado().reloj,
      registro: crearRegistro({ nivel: "info", escribir: () => { throw new Error("sin salida"); } }),
    });
    await expect(vigilante.mirar()).resolves.toBeUndefined();
    expect([...vigilante.llavero().claves.keys()]).toEqual(["v1"]);
  });
});
