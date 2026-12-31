import { describe, expect, test } from "vitest";
import { CODIGO, HORAS_2, RENOVACION, ACCESO } from "./apoyo/montaje";
import { crearMundo } from "./apoyo/mundo";
import { empezado } from "./apoyo/retorno";
import { volver } from "@/conexion-x/volver";

describe("de punta a punta en memoria", () => {
  test("conectar → identificar → confirmar → leer → renovar → retirar", async () => {
    const m = crearMundo();
    expect(await m.leer()).toMatchObject({ resultado: "sin_permiso" });

    const { retorno } = await empezado(m.web);
    expect(await volver(m.web, retorno(`code=${CODIGO}`))).toBeNull();
    expect(await m.leer()).toMatchObject({ resultado: "sin_permiso" });
    await m.identificar();
    expect(await m.leer()).toMatchObject({ resultado: "sin_permiso" });
    const id = (await m.filas()).at(-1)!.id;
    expect(await m.web.almacen.confirmar(id)).toBe(true);

    expect(await m.leer()).toMatchObject({ resultado: "ciclo", ciclo: { resultado: "leido" } });
    expect(await m.lectura.ids()).toEqual(["1001", "1002", "1003", "2001", "2002"]);
    expect(m.usados.at(-1)).toBe(`Bearer ${ACCESO}-1`);

    m.avanzar(HORAS_2 - 10 * 60_000);
    expect(await m.leer()).toMatchObject({ resultado: "ciclo" });
    expect(m.usados.at(-1)).toBe(`Bearer ${ACCESO}-2`);
    expect((await m.filas()).at(-1)).toMatchObject({ estado: "vigente", tokenVersion: 2 });

    expect(await m.web.almacen.pedirRetiro(id, "pedido")).toBe(true);
    expect(await m.leer()).toMatchObject({ resultado: "sin_permiso" });
    await m.retirar();
    expect(m.oauth.filter((p) => p.ruta === "revoke").map((p) => p.cuerpo.get("token"))).toEqual([
      `${RENOVACION}-2`,
      `${ACCESO}-2`,
    ]);
    expect((await m.filas()).at(-1)).toMatchObject({ estado: "cerrada", permisoSobre: null, revisarEnX: false });
  });
});
