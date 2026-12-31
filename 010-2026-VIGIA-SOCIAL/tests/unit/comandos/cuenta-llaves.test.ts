/** `cuenta:llaves` con una base simulada. */
import { describe, expect, test } from "vitest";
import { llavesEnTransaccion } from "@/comandos/cuenta/llaves";
import { baseDeCuentas, COMUN, fallo, LLAVE, OPERADORA, RETIRADA } from "./cuentas-simuladas";

const FILA = {
  id: LLAVE,
  equipo: "celular",
  creada: new Date("2031-05-04T10:00:00.000Z"),
  ultimoUso: null,
  sincronizable: true,
  revocada: null,
};
const DATOS = { correo: COMUN.correo, operador: OPERADORA.correo };

describe("cuenta:llaves", () => {
  test("devuelve las llaves de la cuenta, con los correos normalizados", async () => {
    const base = baseDeCuentas({ llaves: [{ usuarioId: COMUN.id, fila: FILA }] });
    const datos = { correo: " Comun@Ejemplo.Example ", operador: "OPERADORA@ejemplo.example" };
    await expect(llavesEnTransaccion(base.tx, datos)).resolves.toEqual([FILA]);
  });

  test("solo lee: no escribe ni audita", async () => {
    const base = baseDeCuentas();
    await llavesEnTransaccion(base.tx, DATOS);
    expect(base.escrituras()).toEqual([]);
  });

  test("la consulta pide solo las seis columnas acordadas", async () => {
    const base = baseDeCuentas();
    await llavesEnTransaccion(base.tx, DATOS);
    const sql = base.sentencias[base.posicion("FROM llave_acceso")]!.sql;
    expect(sql.match(/l\.\w+/g)!.filter((c) => c !== "l.usuario_id").sort()).toEqual(
      ["l.creada_en", "l.creada_en", "l.equipo", "l.id", "l.id", "l.revocada_en", "l.sincronizable", "l.ultimo_uso"],
    );
    expect(sql).not.toMatch(/\*|credencial|clave_publica|identificador|correo/);
  });

  test.each([COMUN.correo, RETIRADA.correo])("una cuenta sin llaves (%s) da lista vacía", async (correo) => {
    await expect(llavesEnTransaccion(baseDeCuentas().tx, { ...DATOS, correo })).resolves.toEqual([]);
  });

  test("un correo desconocido es un error", async () => {
    const base = baseDeCuentas();
    const promesa = llavesEnTransaccion(base.tx, { ...DATOS, correo: "nadie@ejemplo.example" });
    expect(await fallo(promesa)).toBe("No hay una cuenta con ese correo: no se cambió nada.");
    expect(base.posicion("FROM llave_acceso")).toBe(-1);
  });

  test("un correo sin forma no llega a la base", async () => {
    const base = baseDeCuentas();
    await fallo(llavesEnTransaccion(base.tx, { ...DATOS, correo: "sin-arroba" }));
    expect(base.sentencias).toEqual([]);
  });
});
