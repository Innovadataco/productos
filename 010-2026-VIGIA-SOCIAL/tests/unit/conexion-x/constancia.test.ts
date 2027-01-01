import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { AJUSTES_CONEXION } from "@/conexion-x/tipos";
import {
  columnasDeConstancia, comprobado, constanciaDe, finDeRetiro, puedeComprobar, SIN_CONSTANCIA, trasComprobar, trasEnviar,
  type Constancia,
} from "@/conexion-x/constancia";

const AHORA = new Date("2030-01-02T00:00:00.000Z");
const MARGEN = 300_000;
const en = (ms: number) => new Date(AHORA.getTime() + ms);
const SI = { confirmado: true, estado: 200, error: null, salio: true };
const NO = { confirmado: false, estado: 400, error: "invalid_request", salio: true };
const dicho = { en: AHORA, estado: 200, error: null };
const LOS_DOS: Constancia = { ...SIN_CONSTANCIA, renovacion: dicho, acceso: dicho };
const caido = (cuando = AHORA): Constancia => ({ ...LOS_DOS, comprobacion: { en: cuando, estado: 401 } });

describe("lo que X contestó a cada envío", () => {
  test("cada confirmación queda por separado, con su estado y su error", () => {
    expect(trasEnviar(SIN_CONSTANCIA, { renovacion: SI, acceso: NO }, AHORA)).toEqual({
      renovacion: dicho,
      acceso: { en: null, estado: 400, error: "invalid_request" },
      comprobacion: { en: null, estado: null },
    });
  });

  test("lo que no se envió queda como estaba", () => {
    const antes = trasEnviar(SIN_CONSTANCIA, { renovacion: SI, acceso: NO }, AHORA);
    expect(trasEnviar(antes, { acceso: SI }, en(1))).toMatchObject({ renovacion: { en: AHORA }, acceso: { en: en(1) } });
  });
});

test("un reenvío que no sale no borra lo último que se supo", () => {
  const antes = trasEnviar(SIN_CONSTANCIA, { renovacion: NO, acceso: NO }, AHORA);
  const noSalio = { confirmado: false, estado: null, error: null, salio: false };
  expect(trasEnviar(antes, { renovacion: noSalio, acceso: noSalio }, en(1))).toEqual(antes);
});

test.each([199, 600, 999])("un estado %i, que la base no guarda, es «no se sabe»", (estado) => {
  const raro = { confirmado: false, estado, error: "otro", salio: true };
  expect(trasEnviar(SIN_CONSTANCIA, { renovacion: raro }, AHORA)).toEqual(SIN_CONSTANCIA);
  expect(trasComprobar(LOS_DOS, estado, AHORA).comprobacion).toEqual({ en: AHORA, estado: null });
});

test("el margen del código es el de la base", () => {
  const sql = readFileSync(new URL("../../../prisma/migrations/0052_x_retiro_confirmado/migration.sql", import.meta.url), "utf8");
  expect(sql).toContain(`interval '${AJUSTES_CONEXION.margenComprobacionMs / 60_000} minutes'`);
});

describe("la comprobación", () => {
  test.each([200, 204, 299])("un %i anula las dos confirmaciones", (estado) => {
    const c = trasComprobar(LOS_DOS, estado, en(5));
    expect([c.renovacion.en, c.acceso.en]).toEqual([null, null]);
    expect(c.comprobacion).toEqual({ en: en(5), estado });
  });

  test.each([401, 403, 429, 503, null])("un %s no borra nada", (estado) => {
    expect(trasComprobar(LOS_DOS, estado, en(5))).toEqual({ ...LOS_DOS, comprobacion: { en: en(5), estado } });
  });

  test("solo con los dos confirmados y el acceso con tiempo de sobra", () => {
    expect(puedeComprobar(LOS_DOS, en(MARGEN), AHORA, MARGEN)).toBe(true);
    expect(puedeComprobar(LOS_DOS, en(MARGEN - 1), AHORA, MARGEN)).toBe(false);
    expect(puedeComprobar({ ...LOS_DOS, acceso: SIN_CONSTANCIA.acceso }, en(MARGEN), AHORA, MARGEN)).toBe(false);
    expect(puedeComprobar({ ...LOS_DOS, renovacion: SIN_CONSTANCIA.renovacion }, en(MARGEN), AHORA, MARGEN)).toBe(false);
  });

  test("prueba el retiro un 401 recibido con margen, después de las dos confirmaciones", () => {
    expect(comprobado(caido(), en(MARGEN), MARGEN)).toBe(true);
    expect(comprobado(caido(), en(MARGEN - 1), MARGEN)).toBe(false);
    expect(comprobado(caido(en(-1)), en(MARGEN), MARGEN)).toBe(false);
    expect(comprobado(LOS_DOS, en(MARGEN), MARGEN)).toBe(false);
    for (const estado of [200, 403, 500, null]) {
      expect(comprobado({ ...LOS_DOS, comprobacion: { en: AHORA, estado } }, en(MARGEN), MARGEN)).toBe(false);
    }
  });
});

describe("cómo termina", () => {
  test.each<[string, Constancia, Date, string | null]>([
    ["comprobado", caido(), en(MARGEN), "comprobado"],
    ["confirmados los dos, sin comprobar y vivo", LOS_DOS, en(1), null],
    ["confirmados los dos y ya vencido", LOS_DOS, AHORA, "sin_comprobar"],
    ["solo la renovación y el acceso vencido", { ...LOS_DOS, acceso: SIN_CONSTANCIA.acceso }, AHORA, "sin_comprobar"],
    ["solo el acceso, ya vencido", { ...LOS_DOS, renovacion: SIN_CONSTANCIA.renovacion }, AHORA, null],
    ["nada", SIN_CONSTANCIA, AHORA, null],
  ])("%s", (_, c, venceEn, fin) => {
    expect(finDeRetiro(c, venceEn, AHORA, MARGEN)).toBe(fin);
  });
});

test("ida y vuelta con las columnas", () => {
  const c = trasComprobar(trasEnviar(SIN_CONSTANCIA, { renovacion: SI, acceso: NO }, AHORA), 503, en(9));
  const f = columnasDeConstancia(c);
  expect(constanciaDe({
    retiroRenovacionEn: f.retiro_renovacion_en, retiroRenovacionEstado: f.retiro_renovacion_estado,
    retiroRenovacionError: f.retiro_renovacion_error, retiroAccesoEn: f.retiro_acceso_en,
    retiroAccesoEstado: f.retiro_acceso_estado, retiroAccesoError: f.retiro_acceso_error,
    retiroComprobacionEn: f.retiro_comprobacion_en, retiroComprobacionEstado: f.retiro_comprobacion_estado,
  })).toEqual(c);
});
