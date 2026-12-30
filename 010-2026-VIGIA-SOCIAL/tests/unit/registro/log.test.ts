import { afterEach, describe, expect, test, vi } from "vitest";
import { crearRegistro } from "@/registro/log";
import type { NivelLog } from "@/config/entorno";

function capturar(nivel: NivelLog) {
  const lineas: string[] = [];
  const registro = crearRegistro({ nivel, escribir: (linea) => lineas.push(linea) });
  return { registro, lineas };
}

describe("crearRegistro", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  test("escribe una línea JSON con ts ISO, nivel, msg y datos", () => {
    vi.useFakeTimers({ now: new Date("2030-01-02T03:04:05.006Z") });
    const { registro, lineas } = capturar("info");
    registro.info("hola", { cuenta: "@cuenta_ejemplo" });
    expect(lineas).toHaveLength(1);
    expect(lineas[0]?.endsWith("\n")).toBe(true);
    expect(JSON.parse(lineas[0] ?? "")).toEqual({
      ts: "2030-01-02T03:04:05.006Z",
      nivel: "info",
      msg: "hola",
      cuenta: "@cuenta_ejemplo",
    });
  });

  test.each([
    ["debug", ["debug", "info", "warn", "error"]],
    ["info", ["info", "warn", "error"]],
    ["warn", ["warn", "error"]],
    ["error", ["error"]],
  ] as const)("con nivel %s filtra los inferiores", (minimo, esperados) => {
    const { registro, lineas } = capturar(minimo);
    registro.debug("a");
    registro.info("b");
    registro.warn("c");
    registro.error("d");
    expect(lineas.map((linea) => JSON.parse(linea).nivel)).toEqual(esperados);
  });

  test("saltos de línea y unicode no parten la línea", () => {
    const { registro, lineas } = capturar("info");
    registro.info("uno\ndos 🚨", { detalle: "a\r\nb" });
    expect(lineas[0]?.trimEnd()).not.toContain("\n");
    expect(JSON.parse(lineas[0] ?? "")).toMatchObject({ msg: "uno\ndos 🚨", detalle: "a\r\nb" });
  });

  test("los datos no pueden suplantar ts, nivel ni msg", () => {
    const { registro, lineas } = capturar("info");
    registro.warn("real", { ts: "falso", nivel: "debug", msg: "falso" });
    const linea = JSON.parse(lineas[0] ?? "");
    expect(linea).toMatchObject({ nivel: "warn", msg: "real" });
    expect(linea.ts).not.toBe("falso");
  });

  test("datos no serializables no tumban el proceso y se conserva el mensaje", () => {
    const { registro, lineas } = capturar("info");
    const circular: Record<string, unknown> = {};
    circular.yo = circular;
    registro.error("falló", circular);
    expect(lineas.map((linea) => JSON.parse(linea))).toMatchObject([{ msg: "falló", datos: "no serializables" }]);
  });

  test("un Error en los datos sale con nombre y mensaje, sin pila", () => {
    const { registro, lineas } = capturar("info");
    registro.error("falló", { error: new TypeError("dato inventado"), lista: [new Error("otro")] });
    const linea = JSON.parse(lineas[0] ?? "");
    expect(linea.error).toEqual({ name: "TypeError", message: "dato inventado" });
    expect(linea.lista).toEqual([{ name: "Error", message: "otro" }]);
    expect(lineas[0]).not.toContain("stack");
  });

  test("un bigint sale como cadena y conserva el resto de los datos", () => {
    const { registro, lineas } = capturar("info");
    registro.info("grande", { n: 9007199254740993n, otro: 1 });
    expect(JSON.parse(lineas[0] ?? "")).toMatchObject({ msg: "grande", n: "9007199254740993", otro: 1 });
  });

  test.each([
    ["que suplanta los campos", () => ({ ts: "falso", nivel: "debug", msg: "falso" })],
    ["que devuelve undefined", () => undefined],
  ])("un toJSON %s en los datos no toca la línea", (_caso, toJSON) => {
    const { registro, lineas } = capturar("info");
    registro.warn("real", { toJSON, otro: 1 });
    const linea = JSON.parse(lineas[0] ?? "");
    expect(linea).toMatchObject({ nivel: "warn", msg: "real", otro: 1 });
    expect(linea.ts).not.toBe("falso");
  });

  test("por omisión escribe en process.stdout", () => {
    const escribir = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    crearRegistro({ nivel: "info" }).info("a stdout");
    expect(escribir).toHaveBeenCalledOnce();
    expect(JSON.parse(String(escribir.mock.calls[0]?.[0])).msg).toBe("a stdout");
  });
});
