import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import { sellarPermiso } from "@/lectura/permiso";
import { crearRegistro } from "@/registro/log";
import { crearPermisoDoble, permisoInventado } from "./apoyo/permiso-doble";

describe("el permiso no se serializa ni se registra", () => {
  test.each<[string, () => string]>([
    ["JSON", () => JSON.stringify(permisoInventado())],
    ["anidado en JSON", () => JSON.stringify({ permiso: permisoInventado() })],
    ["plantilla", () => `${permisoInventado()}`],
    ["inspect", () => inspect(permisoInventado(), { depth: 5, showHidden: false })],
  ])("por %s no muestra nada", (_via, escribir) => {
    const salida = escribir();
    expect(salida).toContain("[permiso]");
    expect(salida).not.toMatch(/token|cuenta|version/);
  });

  test("en el registro no sale", () => {
    const lineas: string[] = [];
    const registro = crearRegistro({ nivel: "debug", escribir: (l) => lineas.push(l) });
    registro.info("ciclo", { permiso: permisoInventado() });
    registro.info("suelto", { ...permisoInventado() });
    expect(lineas[0]).toContain('"permiso":"[permiso]"');
    expect(lineas.join("")).not.toContain("token-inventado");
  });

  test("conserva sus datos y no se puede cambiar", () => {
    const permiso = permisoInventado("3");
    expect([permiso.token.revelar(), permiso.cuenta.id, permiso.version]).toEqual(["token-inventado-3", "7", "3"]);
    expect(Object.isFrozen(permiso) && Object.isFrozen(permiso.cuenta)).toBe(true);
  });

  test("un token sin envolver se rechaza sin repetirlo", () => {
    const suelto = { token: "token-inventado", cuenta: { id: "7" }, version: "1" };
    expect(() => sellarPermiso(suelto as never)).toThrow(/permiso/);
    expect(() => sellarPermiso(suelto as never)).not.toThrow(/token-inventado/);
  });

  test("el doble renueva solo la versión rechazada", async () => {
    const { pieza, pedidos } = crearPermisoDoble();
    expect((await pieza.renovar("0"))?.version).toBe("1");
    expect((await pieza.renovar("1"))?.version).toBe("2");
    expect((await pieza.obtener())?.version).toBe("2");
    expect(pedidos).toEqual(["renovar 0", "renovar 1", "obtener"]);
  });
});
