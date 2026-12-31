import { describe, expect, test } from "vitest";
import { AJUSTES_CONEXION, ESTADOS_FILA, ROLES_X, type EstadoFila, type RolX } from "@/conexion-x/tipos";
import {
  esperaDeRetiro,
  motivoPermitido,
  pasoPermitido,
  retiroHecho,
  TRANSICIONES,
} from "@/conexion-x/transiciones";
import { MOTIVOS_X, type MotivoX } from "@/conexion-x/contrato";

/** La sección C del plan, escrita aparte: si la tabla cambia, esto tiene que cambiar a propósito. */
const ESPERADO: Record<string, readonly MotivoX[]> = {
  "web canjeando identificando": [],
  "web canjeando cerrada": [
    "codigo_rechazado", "x_no_disponible", "configuracion", "permisos", "canje_incompleto", "canje_incierto",
  ],
  "agente canjeando cerrada": ["canje_incierto"],
  "migrador canjeando cerrada": ["baja", "pedido"],
  "agente identificando por_confirmar": [],
  "agente identificando por_retirar": [
    "sin_saldo", "sin_configurar", "no_se_supo_la_cuenta", "cuenta_distinta", "sin_respuesta",
  ],
  "web identificando por_retirar": ["pedido", "sin_respuesta"],
  "migrador identificando por_retirar": ["baja", "pedido"],
  "web por_confirmar vigente": [],
  "web por_confirmar por_retirar": ["rechazada", "sin_respuesta"],
  "agente por_confirmar por_retirar": ["sin_respuesta"],
  "migrador por_confirmar por_retirar": ["baja", "pedido"],
  "web vigente por_retirar": ["pedido"],
  "agente vigente por_retirar": ["renovacion_incierta"],
  "migrador vigente por_retirar": ["baja", "pedido"],
  "agente vigente cerrada": ["caducada", "permisos", "renovacion_incompleta"],
  // Conserva el motivo con el que entró en `por_retirar`.
  "agente por_retirar cerrada": [],
  "migrador por_retirar cerrada": [],
};

const combinaciones = ROLES_X.flatMap((rol) =>
  ESTADOS_FILA.flatMap((de) => ESTADOS_FILA.map((a) => [rol, de, a] as const)),
);

describe("tabla de transiciones", () => {
  test("son tres roles y seis estados", () => {
    expect([ROLES_X.length, ESTADOS_FILA.length, combinaciones.length]).toEqual([3, 6, 108]);
  });

  test.each(combinaciones)("%s: %s → %s", (rol, de, a) => {
    expect(pasoPermitido(rol, de, a)).toBe(`${rol} ${de} ${a}` in ESPERADO);
  });

  test.each(combinaciones)("motivos de %s: %s → %s", (rol, de, a) => {
    const permitidos = MOTIVOS_X.filter((m) => motivoPermitido(rol, de, a, m));
    expect(permitidos.sort()).toEqual([...(ESPERADO[`${rol} ${de} ${a}`] ?? [])].sort());
  });

  test("quién dice «sin motivo»: solo los pasos que no lo llevan o lo conservan", () => {
    const sin = combinaciones.filter(([r, de, a]) => motivoPermitido(r, de, a, null)).map((c) => c.join(" "));
    expect(sin.sort()).toEqual(Object.keys(ESPERADO).filter((k) => ESPERADO[k]?.length === 0).sort());
  });

  test("la tabla se puede recorrer para el disparador y no tiene filas repetidas ni mutables", () => {
    const claves = TRANSICIONES.map((t) => `${t.rol} ${t.de} ${t.a}`);
    expect(claves.sort()).toEqual(Object.keys(ESPERADO).sort());
    expect(Object.isFrozen(TRANSICIONES)).toBe(true);
    expect(TRANSICIONES.every((t) => Object.isFrozen(t) && Object.isFrozen(t.motivos))).toBe(true);
  });

  test("nadie sale de cerrada y un rol o estado ajeno no pasa", () => {
    expect(TRANSICIONES.filter((t) => t.de === "cerrada")).toEqual([]);
    expect(pasoPermitido("ingreso" as RolX, "por_confirmar", "vigente")).toBe(false);
    expect(pasoPermitido("web", "otro" as EstadoFila, "vigente")).toBe(false);
  });
});

describe("retiro", () => {
  const min = 60_000;
  test.each([
    [0, min], [1, min], [2, 2 * min], [3, 4 * min], [9, 256 * min], [10, 360 * min], [10_000, 360 * min],
  ])("tras %i intentos espera %i ms", (intentos, ms) => {
    expect(esperaDeRetiro(intentos, AJUSTES_CONEXION)).toBe(ms);
  });

  const ahora = new Date("2030-01-02T00:00:00.000Z");
  const despues = new Date(ahora.getTime() + 1);
  test.each<[boolean, boolean, Date, boolean]>([
    [true, true, despues, true],
    [true, false, despues, false],
    [true, false, ahora, true],
    [false, true, despues, false],
    [false, false, ahora, false],
  ])("renovación %s y acceso %s (vence %s) → %s", (renovacion, acceso, vence, hecho) => {
    expect(retiroHecho({ renovacion, acceso }, vence, ahora)).toBe(hecho);
  });
});
