/** `cuenta:revocar-llaves` con una base simulada. */
import { describe, expect, test } from "vitest";
import { CUENTAS_OCUPADAS } from "@/comandos/candado";
import { revocarEnTransaccion } from "@/comandos/cuenta/revocar";
import { baseDeCuentas, COMUN, fallo, LLAVE, LLAVE_AJENA, OPERADORA, RETIRADA } from "./cuentas-simuladas";

const DATOS = { correo: COMUN.correo, operador: OPERADORA.correo };
const PROPIAS = [{ usuarioId: COMUN.id, fila: { id: LLAVE } }];
const revocacion = (base: ReturnType<typeof baseDeCuentas>) =>
  base.sentencias.find((s) => s.sql.includes("vs010_llaves_revocar"));

describe("cuenta:revocar-llaves", () => {
  test("sin llave revoca todas, con el actor, y devuelve los tres conteos", async () => {
    const base = baseDeCuentas();
    await expect(revocarEnTransaccion(base.tx, DATOS)).resolves.toEqual({ llaves: 1, enlaces: 0, sesiones: 2 });
    expect(revocacion(base)!.valores).toEqual([COMUN.id, null, OPERADORA.id]);
  });

  test("con una llave propia pasa su id", async () => {
    const base = baseDeCuentas({ llaves: PROPIAS });
    await revocarEnTransaccion(base.tx, { ...DATOS, llave: LLAVE });
    expect(revocacion(base)!.valores).toEqual([COMUN.id, LLAVE, OPERADORA.id]);
  });

  test("toma la fila de la persona antes de revocar", async () => {
    const base = baseDeCuentas();
    await revocarEnTransaccion(base.tx, DATOS);
    const persona = base.posicion("FOR NO KEY UPDATE");
    expect(persona).toBeGreaterThan(base.posicion("JOIN administrador_idc"));
    expect(persona).toBeLessThan(base.posicion("vs010_llaves_revocar"));
  });

  test("sin nada que revocar devuelve ceros", async () => {
    const ceros = { llaves: 0, enlaces: 0, sesiones: 0 };
    const base = baseDeCuentas({ llaves: PROPIAS, revocadas: [ceros] });
    await expect(revocarEnTransaccion(base.tx, { ...DATOS, llave: LLAVE })).resolves.toEqual(ceros);
  });

  test.each([RETIRADA.correo, OPERADORA.correo])("admite una cuenta de baja o la propia (%s)", async (correo) => {
    await expect(revocarEnTransaccion(baseDeCuentas().tx, { ...DATOS, correo })).resolves.toBeDefined();
  });

  test.each([undefined, LLAVE])("un correo desconocido es un error (llave %s)", async (llave) => {
    const base = baseDeCuentas({ llaves: PROPIAS });
    const promesa = revocarEnTransaccion(base.tx, { ...DATOS, correo: "nadie@ejemplo.example", llave });
    expect(await fallo(promesa)).toBe("No hay una cuenta con ese correo: no se cambió nada.");
    expect(base.escrituras()).toEqual([]);
  });

  test("una llave que no es de esa persona es un error y no revoca", async () => {
    const base = baseDeCuentas({ llaves: PROPIAS });
    const promesa = revocarEnTransaccion(base.tx, { ...DATOS, llave: LLAVE_AJENA });
    expect(await fallo(promesa)).toBe("Esa llave no corresponde a ese correo: no se cambió nada.");
    expect(base.escrituras()).toEqual([]);
  });

  test.each(["", "no-es-un-id"])("un id de llave mal formado (%j) no llega a la base", async (llave) => {
    const base = baseDeCuentas();
    await fallo(revocarEnTransaccion(base.tx, { ...DATOS, llave }));
    expect(base.sentencias).toEqual([]);
  });

  test("si la base no devuelve los conteos, falla", async () => {
    const base = baseDeCuentas({ revocadas: [] });
    expect(await fallo(revocarEnTransaccion(base.tx, DATOS))).toBe("La base no devolvió el resultado de la revocación.");
  });

  test("con la persona ocupada da el mensaje acordado", async () => {
    const base = baseDeCuentas({ ocupada: "FOR NO KEY UPDATE" });
    expect(await fallo(revocarEnTransaccion(base.tx, DATOS))).toBe(CUENTAS_OCUPADAS);
    expect(base.escrituras()).toEqual([]);
  });
});
