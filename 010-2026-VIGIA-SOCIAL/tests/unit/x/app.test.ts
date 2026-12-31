/** Las llaves de la app de X salen del entorno: las dos o ninguna, y el secreto no se deja ver. */
import { describe, expect, test } from "vitest";
import { leerAppX } from "@/x/app";

const ID = "app-inventada";
const SECRETO = "secreto-inventado";

describe("leerAppX", () => {
  test("con las dos, las entrega y el secreto no se muestra", () => {
    const app = leerAppX({ VIGIA_X_ID_CLIENTE: ` ${ID} `, VIGIA_X_SECRETO_CLIENTE: SECRETO });
    expect(app?.idCliente).toBe(ID);
    expect(app?.secreto?.revelar()).toBe(SECRETO);
    expect(JSON.stringify(app)).not.toContain(SECRETO);
  });

  test.each<[string, Record<string, string>]>([
    ["ninguna", {}],
    ["falta el secreto", { VIGIA_X_ID_CLIENTE: ID }],
    ["falta el id", { VIGIA_X_SECRETO_CLIENTE: SECRETO }],
    ["el secreto está vacío", { VIGIA_X_ID_CLIENTE: ID, VIGIA_X_SECRETO_CLIENTE: "  " }],
    ["el id está vacío", { VIGIA_X_ID_CLIENTE: "", VIGIA_X_SECRETO_CLIENTE: SECRETO }],
  ])("%s: null", (_caso, entorno) => {
    expect(leerAppX(entorno)).toBeNull();
  });
});
