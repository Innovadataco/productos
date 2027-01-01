/** La conexión con X del agente: el aviso de las llaves de la app y el reposo sin nada en vuelo. */
import { describe, expect, test } from "vitest";
import { crearConexion } from "@/agente/conexion";
import { crearRegistro } from "@/registro/log";
import { dependencias } from "../x/apoyo/x-simulado";

const AVISO =
  "faltan las llaves de la app de X: no se renuevan ni se retiran permisos, ni se pregunta qué cuenta entró";

function montar(entorno: Record<string, string>) {
  const lineas: Array<Record<string, unknown>> = [];
  const x = dependencias(() => Promise.reject(new Error("aquí no se llama a X"))).d;
  const conexion = crearConexion({
    enCliente: () => () => Promise.reject(new Error("aquí no se usa la base")),
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
    entorno,
    llavero: () => ({ activa: "v1", claves: new Map(), tandas: new Map() }),
    x,
  });
  return { conexion, lineas, x };
}

describe("crearConexion", () => {
  test("sin las llaves de la app avisa una sola vez, al armarse", () => {
    const { lineas } = montar({ VIGIA_X_ID_CLIENTE: "app-inventada" });
    expect(lineas).toEqual([expect.objectContaining({ nivel: "warn", msg: AVISO })]);
  });

  test("con las dos no avisa, y pone la cuenta y las dependencias de X", () => {
    const m = montar({ VIGIA_X_ID_CLIENTE: "app-inventada", VIGIA_X_SECRETO_CLIENTE: "secreto-inventado" });
    expect(m.lineas).toEqual([]);
    expect(m.conexion.x).toBe(m.x);
    expect(m.conexion.cuentaConectada).toBeTypeOf("function");
  });

  test("sin nada en vuelo, el reposo se resuelve", async () => {
    await expect(montar({}).conexion.reposo()).resolves.toBeUndefined();
  });
});
