// E3b (b) · B3 · I3 · decisión (iii) de Fábrica Inv: la cuenta de `cierres` de la señal 8 es la de los días HÁBILES que usa el MOTOR (`escenarios.dias` = `posicion.diasTotales`), no `acc.cierres.length` del lector
// (que filtra fuente, vigencia, COP y fecha, pero NO fines de semana ni festivos). Contra la base de PRUEBAS (solo `inversiones_test`), con el lector y el motor REALES dentro de la foto de solo lectura:
//   (a) 499 hábiles + 3 filas no hábiles (sábado, domingo y un festivo del calendario) → el lector trae 502 filas, el motor cuenta 499: a 12 meses INSUFICIENTE con `cierres: 499` (mínimo 500) y 1, 3 y 6 con dato;
//   (b) 600 hábiles → los 4 plazos con dato (no se cuenta con el `take` de 250 del lector de la señal 6); (c) 249 → SIN_DATO HISTORIA_INSUFICIENTE; 250 → 1, 3 y 6 con dato y 12 INSUFICIENTE.
// Rojo primero: `correrEscenarios` y `escenarios.dias` no existían. Mutaciones: `cierres` = `acc.cierres.length` (502 → 12 meses con dato: (a) falla); `cierres` = la cuenta de la 6 (250: (b) falla). Datos FICTICIOS.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { enSoloLectura } from "@/conciliacion/leer";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { correrEscenarios } from "@/operar/senales-servidor/corrida-escenarios";
import { leerEntradasDeEscenarios } from "@/operar/senales-servidor/leer-escenarios";
import { senalEscenarios, type SenalEscenariosV3 } from "@/operar/senales/escenarios";
import { senalNoPerder } from "@/operar/senales/no-perder";
import { dosLados } from "../unit/operar/senales/apoyo/tarifas.ficticio";
import { crearEntorno, D, DIA_MS, diasHabilesHasta, HOY, type Entorno, type Especie } from "./apoyo/escenarios-dueno";

const db = new PrismaClient();
let entorno: Entorno;
let p = 0;
/** El último día con cierres: el 30-dic-2027 (hoy es el 31). */
const ULTIMO = new Date("2027-12-30T00:00:00Z");

/** La señal 8 de una compra de 10 a 2.000 sobre la especie, con el lector y el motor reales (foto de solo lectura) y un turno limpio. */
async function laOcho(e: Especie): Promise<{ senal: SenalEscenariosV3; cierres: number | null }> {
  reiniciarTurnoParaPruebas();
  p += 1;
  return enSoloLectura(db, async (tx) => {
    const corrida = await correrEscenarios(tx, { usuarioId: `u-i3-${p}`, hoy: HOY, instrumentoId: e.id, nemotecnico: e.nemotecnico, cantidad: 0n, precioActual: null, cierrePosicion: null, ahoraMs: Date.now() });
    const orden = { lado: "COMPRA", cantidad: 10n, precio: D("2000"), tarifas: dosLados() } as const;
    return { senal: senalEscenarios({ corrida, orden: { ...orden, noPerder: senalNoPerder(orden) } }), cierres: corrida.estado === "CORRIDA" ? corrida.cierres : null };
  });
}
const plazos = (s: SenalEscenariosV3) => {
  if (s.estado !== "INFORMATIVA") throw new Error(`se esperaba INFORMATIVA y salió SIN_DATO ${s.motivoSinDato}`);
  return s.valor.plazos;
};

beforeAll(async () => {
  entorno = await crearEntorno(db, "ci");
}, 60_000);
afterAll(async () => {
  await entorno.limpiar();
  await db.$disconnect();
}, 120_000);

describe("I3 (iii) · la cuenta de cierres de la 8 es la del MOTOR, no la cuenta cruda de filas del lector", () => {
  it("(a) 499 hábiles + sábado + domingo + un festivo: el lector trae 502 filas; el motor cuenta 499; a 12 meses INSUFICIENTE con `cierres: 499`; 1, 3 y 6 con dato", async () => {
    const habiles = await diasHabilesHasta(db, ULTIMO, 499);
    const primero = habiles[0]!;
    // un sábado y un domingo dentro del rango y un festivo (día de semana que el calendario marca no hábil)
    let sabado = ULTIMO;
    while (sabado.getUTCDay() !== 6) sabado = new Date(sabado.getTime() - DIA_MS);
    const domingo = new Date(sabado.getTime() + DIA_MS);
    const festivos = await db.calendarioBvc.findMany({ where: { esHabil: false, dia: { gt: primero, lt: ULTIMO } }, select: { dia: true }, orderBy: { dia: "desc" } });
    const festivo = festivos.find((f) => f.dia.getUTCDay() % 6 !== 0)?.dia;
    if (festivo === undefined) throw new Error("la base de pruebas no trae un festivo de día de semana en el rango: la prueba no tiene dientes");
    const noHabiles = [sabado, domingo, festivo];
    const todas = [...habiles, ...noHabiles].sort((x, y) => x.getTime() - y.getTime());
    expect(todas).toHaveLength(502);
    const e = await entorno.especie("A", todas);

    // el lector no los filtra: 502 filas (la trampa de `acc.cierres.length`)
    const leida = await enSoloLectura(db, (tx) => leerEntradasDeEscenarios(tx, HOY, { instrumentoId: e.id, nemotecnico: e.nemotecnico, cantidad: 0n }));
    const accion = leida.posiciones[0]!;
    expect(accion.tipo === "ACCION" ? accion.cierres.length : -1, "filas que trae el lector").toBe(502);

    const { senal, cierres } = await laOcho(e);
    expect(cierres, "los días hábiles que cuenta el motor").toBe(499);
    expect(senal.estado).toBe("INFORMATIVA");
    const lista = plazos(senal);
    expect(lista.map((x) => x.meses)).toEqual([1, 3, 6, 12]);
    expect(lista.slice(0, 3).map((x) => x.estado)).toEqual(["OK", "OK", "OK"]);
    expect(lista[3]).toEqual({ meses: 12, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres: 499, minimo: 500 });
  });

  it("(b) 600 hábiles: los 4 plazos con dato (la cuenta no sale de los 250 de la señal 6)", async () => {
    const e = await entorno.especie("B", await diasHabilesHasta(db, ULTIMO, 600));
    const { senal, cierres } = await laOcho(e);
    expect(cierres).toBe(600);
    expect(plazos(senal).map((x) => x.estado)).toEqual(["OK", "OK", "OK", "OK"]);
  });

  it("(c) 249 hábiles: SIN_DATO HISTORIA_INSUFICIENTE (el motor da HISTORIA_CORTA)", async () => {
    const e = await entorno.especie("C", await diasHabilesHasta(db, ULTIMO, 249));
    const { senal } = await laOcho(e);
    expect(senal).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "HISTORIA_INSUFICIENTE", valor: null });
  });

  it("(c) 250 hábiles: la señal con dato a 1, 3 y 6 meses y 12 meses INSUFICIENTE (250 de 500)", async () => {
    const e = await entorno.especie("D", await diasHabilesHasta(db, ULTIMO, 250));
    const { senal, cierres } = await laOcho(e);
    expect(cierres).toBe(250);
    const lista = plazos(senal);
    expect(lista.slice(0, 3).map((x) => x.estado)).toEqual(["OK", "OK", "OK"]);
    expect(lista[3]).toEqual({ meses: 12, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres: 250, minimo: 500 });
  });

  it("sin ningún cierre: SIN_DATO SIN_CIERRES (cierres 0)", async () => {
    const e = await entorno.especie("E", []);
    const { senal, cierres } = await laOcho(e);
    expect(cierres).toBe(0);
    expect(senal).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "SIN_CIERRES" });
  });
});
