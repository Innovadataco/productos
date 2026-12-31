/** El turno común de los comandos de cuenta: orden de candados y aviso de ocupado. */
import { describe, expect, test, vi } from "vitest";
import { CUENTAS_OCUPADAS } from "@/comandos/candado";
import { enTurnoDeCuentas } from "@/comandos/cuenta/operador";
import { baseDeCuentas, COMUN, fallo, MIGRADOR, OPERADORA } from "./cuentas-simuladas";

describe("enTurnoDeCuentas", () => {
  test("rol, plazo, tabla y operador, en ese orden, y luego el trabajo con el actor", async () => {
    const base = baseDeCuentas();
    await expect(enTurnoDeCuentas(base.tx, OPERADORA.correo, async (actor) => actor)).resolves.toBe(OPERADORA.id);
    expect(base.sentencias.map((s) => s.sql.split(" ")[0])).toEqual(["SELECT", "SET", "LOCK", "SELECT"]);
    expect(base.posicion("pg_roles")).toBe(0);
    expect(base.posicion("JOIN administrador_idc")).toBe(3);
  });

  test("con un operador que no es administrador no hay trabajo", async () => {
    const trabajo = vi.fn(async () => 1);
    const mensaje = await fallo(enTurnoDeCuentas(baseDeCuentas().tx, COMUN.correo, trabajo));
    expect(mensaje).toBe("El --operador tiene que ser un administrador de IDC activo.");
    expect(trabajo).not.toHaveBeenCalled();
  });

  test("con otro rol de base se niega antes de tomar candados", async () => {
    const base = baseDeCuentas({ rol: { ...MIGRADOR, actual: "vs010_app" } });
    expect(await fallo(enTurnoDeCuentas(base.tx, OPERADORA.correo, async () => 1))).toMatch(/vs010_migrador/);
    expect(base.sentencias).toHaveLength(1);
  });

  test.each(["LOCK TABLE", "JOIN administrador_idc"])("ocupado en «%s»: el mensaje acordado", async (ocupada) => {
    const base = baseDeCuentas({ ocupada });
    expect(await fallo(enTurnoDeCuentas(base.tx, OPERADORA.correo, async () => 1))).toBe(CUENTAS_OCUPADAS);
  });

  test("también traduce el ocupado que salga del trabajo", async () => {
    const ocupado = Object.assign(new Error("inventado"), { meta: { code: "55P03" } });
    const promesa = enTurnoDeCuentas(baseDeCuentas().tx, OPERADORA.correo, async () => Promise.reject(ocupado));
    expect(await fallo(promesa)).toBe(CUENTAS_OCUPADAS);
  });
});
