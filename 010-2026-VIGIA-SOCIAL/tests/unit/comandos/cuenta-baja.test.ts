/** `cuenta:baja` con una base simulada. */
import { describe, expect, test } from "vitest";
import { CUENTAS_OCUPADAS } from "@/comandos/candado";
import { AVISO_DE_BAJA, bajaDeCuentaEnTransaccion } from "@/comandos/cuenta/baja";
import { baseDeCuentas, COMUN, fallo, OPERADORA, RETIRADA } from "./cuentas-simuladas";

const DATOS = { correo: COMUN.correo, operador: OPERADORA.correo };
const SIN_CUENTA = "No hay una cuenta activa con ese correo: no se cambió nada.";

describe("cuenta:baja", () => {
  test("pasa a baja y audita con el actor, en la misma transacción", async () => {
    const base = baseDeCuentas();
    await expect(bajaDeCuentaEnTransaccion(base.tx, DATOS)).resolves.toEqual({ usuarioId: COMUN.id });
    const [cambio, auditoria, ...resto] = base.escrituras();
    expect(cambio!.sql).toMatch(/^UPDATE usuario SET estado = 'baja'/);
    expect(cambio!.valores).toEqual([COMUN.id]);
    expect(auditoria!.sql).toMatch(/^INSERT INTO auditoria_cuenta \(usuario_id, actor_id, accion\).*'USUARIO_BAJA'/);
    expect(auditoria!.valores).toEqual([COMUN.id, OPERADORA.id]);
    expect(resto).toEqual([]);
  });

  test.each([RETIRADA.correo, "nadie@ejemplo.example"])("sin cuenta activa (%s) no cambia nada", async (correo) => {
    const base = baseDeCuentas();
    expect(await fallo(bajaDeCuentaEnTransaccion(base.tx, { ...DATOS, correo }))).toBe(SIN_CUENTA);
    expect(base.escrituras()).toEqual([]);
  });

  test("nadie se da de baja a sí mismo, aunque escriba distinto su correo", async () => {
    const base = baseDeCuentas();
    const promesa = bajaDeCuentaEnTransaccion(base.tx, { ...DATOS, correo: " Operadora@Ejemplo.Example" });
    expect(await fallo(promesa)).toBe(
      "No puede darse de baja a sí mismo: pídaselo a otro administrador.",
    );
    expect(base.escrituras()).toEqual([]);
  });

  test("si el cambio no toca una fila, no audita", async () => {
    const base = baseDeCuentas({ cambiadas: 0 });
    expect(await fallo(bajaDeCuentaEnTransaccion(base.tx, DATOS))).toBe(SIN_CUENTA);
    expect(base.escrituras()).toHaveLength(1);
  });

  test("con la persona ocupada da el mensaje acordado", async () => {
    const base = baseDeCuentas({ ocupada: "FOR NO KEY UPDATE" });
    expect(await fallo(bajaDeCuentaEnTransaccion(base.tx, DATOS))).toBe(CUENTAS_OCUPADAS);
    expect(base.escrituras()).toEqual([]);
  });

  test("el aviso dice que no hay vuelta atrás ni se reutiliza el correo", () => {
    expect(AVISO_DE_BAJA).toBe("La baja no tiene vuelta atrás y ese correo no se puede volver a usar.");
  });
});
