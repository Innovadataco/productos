import { describe, expect, test } from "vitest";
import {
  NIVEL_LOG_OMISION,
  PUERTO_OMISION,
  SESION_INACTIVIDAD_MAXIMA_MIN,
  SESION_VIDA_MAXIMA_MIN,
  VERSION_OMISION,
  leerDuracionDeSesion,
  leerEntorno,
} from "@/config/entorno";

describe("leerEntorno", () => {
  test("sin variables usa las omisiones documentadas", () => {
    expect(leerEntorno({})).toEqual({ puerto: 5011, nivelLog: "info", version: "local" });
    expect([PUERTO_OMISION, NIVEL_LOG_OMISION, VERSION_OMISION]).toEqual([5011, "info", "local"]);
  });

  test("trata la cadena vacía como ausente", () => {
    expect(leerEntorno({ VIGIA_PUERTO: "", VIGIA_NIVEL_LOG: "", APP_VERSION: "" })).toEqual(leerEntorno({}));
  });

  test("lee los valores del entorno", () => {
    const entorno = leerEntorno({ VIGIA_PUERTO: "7010", VIGIA_NIVEL_LOG: "debug", APP_VERSION: "version-de-prueba" });
    expect(entorno).toEqual({ puerto: 7010, nivelLog: "debug", version: "version-de-prueba" });
  });

  test.each(["1", "65535"])("acepta el puerto límite %s", (puerto) => {
    expect(leerEntorno({ VIGIA_PUERTO: puerto }).puerto).toBe(Number(puerto));
  });

  test.each(["0", "65536", "-1", "80.5", "abc", "1e3", "0x50", " ", "５０１０"])("rechaza el puerto %j", (puerto) => {
    expect(() => leerEntorno({ VIGIA_PUERTO: puerto })).toThrow(/VIGIA_PUERTO/);
  });

  test.each(["raro", "INFO", "toString"])("rechaza el nivel %j", (nivel) => {
    expect(() => leerEntorno({ VIGIA_NIVEL_LOG: nivel })).toThrow(/VIGIA_NIVEL_LOG.*debug.*info.*warn.*error/);
  });

  test("el mensaje de error no vuelca el resto del entorno", () => {
    const env = { VIGIA_PUERTO: "malo", SECRETO_FICTICIO: "valor-que-no-debe-salir" };
    expect(() => leerEntorno(env)).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("valor-que-no-debe-salir") }),
    );
  });

  test("el resultado es inmutable", () => {
    expect(Object.isFrozen(leerEntorno({}))).toBe(true);
  });
});

describe("leerDuracionDeSesion", () => {
  const VIDA = "VIGIA_SESION_VIDA_MIN";
  const INACTIVIDAD = "VIGIA_SESION_INACTIVIDAD_MIN";

  test("sin variables usa los máximos: 8 horas de vida y 30 minutos de inactividad", () => {
    expect(leerDuracionDeSesion({})).toEqual({ vidaMin: 480, inactividadMin: 30 });
    expect([SESION_VIDA_MAXIMA_MIN, SESION_INACTIVIDAD_MAXIMA_MIN]).toEqual([480, 30]);
  });

  test("trata la cadena vacía como ausente", () => {
    expect(leerDuracionDeSesion({ [VIDA]: "", [INACTIVIDAD]: "" })).toEqual(leerDuracionDeSesion({}));
  });

  test.each([
    ["acortadas", "60", "5"],
    ["en el mínimo", "1", "1"],
    ["en el máximo", "480", "30"],
    ["iguales entre sí", "20", "20"],
  ])("admite duraciones %s", (_caso, vida, inactividad) => {
    expect(leerDuracionDeSesion({ [VIDA]: vida, [INACTIVIDAD]: inactividad })).toEqual({
      vidaMin: Number(vida),
      inactividadMin: Number(inactividad),
    });
  });

  const NO_ADMITIDOS = ["0", "-1", "1.5", "abc", "1e2", "0x10", " ", " 5", "5 ", "５", "9".repeat(40)];

  test.each([...NO_ADMITIDOS, "481"])("rechaza una vida %j y nombra la variable", (valor) => {
    expect(() => leerDuracionDeSesion({ [VIDA]: valor })).toThrow(/^VIGIA_SESION_VIDA_MIN /);
  });

  test.each([...NO_ADMITIDOS, "31"])("rechaza una inactividad %j y nombra la variable", (valor) => {
    expect(() => leerDuracionDeSesion({ [INACTIVIDAD]: valor })).toThrow(/^VIGIA_SESION_INACTIVIDAD_MIN /);
  });

  test.each([VIDA, INACTIVIDAD])("el error de %s no muestra el valor ni el resto del entorno", (variable) => {
    const env = { [variable]: "valor-que-no-debe-salir", SECRETO_FICTICIO: "tampoco-esto" };
    expect(() => leerDuracionDeSesion(env)).toThrow(
      expect.objectContaining({ message: expect.not.stringMatching(/valor-que-no-debe-salir|tampoco-esto/) }),
    );
  });

  test.each([
    ["1", 1],
    ["29", 29],
    ["30", 30],
    ["31", 30],
  ])("acortar solo la vida a %s deja la inactividad en %d", (vida, inactividad) => {
    expect(leerDuracionDeSesion({ [VIDA]: vida })).toEqual({ vidaMin: Number(vida), inactividadMin: inactividad });
  });

  test.each([
    ["las dos dadas", { [VIDA]: "10", [INACTIVIDAD]: "11" }],
    ["las dos en el borde bajo", { [VIDA]: "1", [INACTIVIDAD]: "2" }],
  ])("rechaza una inactividad mayor que la vida (%s)", (_caso, env) => {
    expect(() => leerDuracionDeSesion(env)).toThrow(/VIGIA_SESION_INACTIVIDAD_MIN.*VIGIA_SESION_VIDA_MIN/);
  });

  test("el resultado es inmutable", () => {
    expect(Object.isFrozen(leerDuracionDeSesion({}))).toBe(true);
  });
});
