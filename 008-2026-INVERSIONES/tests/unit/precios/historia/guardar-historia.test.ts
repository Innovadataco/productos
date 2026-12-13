// `guardarHistoria` (E2b-Y, plan §2c): solo inserta en un DÍA VACÍO (sin ninguna fila de esa especie y fecha). Cinco
// clasificaciones: IGUAL, DIFIERE, OTRA_FUENTE, RETIRADO y NUEVO. Aplica `motivoOmision` (se cuenta, nunca retira) y
// NUNCA llama a updateMany. Ensayo = mismas lecturas y mismos conteos sin escribir. Base falsa; FICT y fechas inventadas.
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { guardarHistoria, type EspecieAGuardar } from "@/precios/guardar";
import type { Cierre } from "@/precios/yahoo";
import { baseFalsa, filaFalsa, resumenFilas, type FilaFalsa, type OpcionesBaseFalsa } from "../base-falsa";

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const AHORA = new Date("2024-06-01T15:00:00Z");
const E1 = { id: "e1", nemotecnico: "FICTA" };
const cierre = (dia: string, precio: string, volumen: number | null = 10): Cierre => ({ fecha: utc(dia), precio, volumen });
const especie = (cierres: readonly Cierre[], instrumentoId = "e1"): EspecieAGuardar => ({ instrumentoId, traer: async () => ({ ok: true, cierres: [...cierres] }) });
const CERO = { IGUAL: 0, DIFIERE: 0, OTRA_FUENTE: 0, RETIRADO: 0, NUEVO: 0 };
const SIN_OMITIDAS = { HORARIO: 0, NO_HABIL: 0, SIN_NEGOCIACION: 0, SIN_CALENDARIO: 0 };

function preparar(o: OpcionesBaseFalsa = {}) {
  const b = baseFalsa({ especies: [E1, { id: "e2", nemotecnico: "FICTB" }], ...o });
  const updateMany = vi.spyOn(b.db.precioCierre, "updateMany");
  return { ...b, updateMany };
}
const guardar = (b: ReturnType<typeof preparar>, especies: readonly EspecieAGuardar[], cierres: readonly Cierre[], aplicar = true, ahora = AHORA) =>
  guardarHistoria(b.db, especies, { desde: cierres.map((c) => c.fecha).sort((x, y) => x.getTime() - y.getTime())[0] ?? utc("2024-03-11"), hasta: cierres.map((c) => c.fecha).sort((x, y) => y.getTime() - x.getTime())[0] ?? utc("2024-03-11"), ahora, aplicar });

describe("guardarHistoria · las cinco clasificaciones de un día", () => {
  it("NUEVO: día vacío → inserta una fila yahoo vigente, NO_VERIFICADO sin certificación de ese día", async () => {
    const b = preparar();
    const r = await guardar(b, [especie([cierre("2024-03-11", "1000.5")])], [cierre("2024-03-11", "1000.5")]);
    expect(r).toEqual({ especies: 1, clasificaciones: { ...CERO, NUEVO: 1 }, omitidas: SIN_OMITIDAS, fallidas: [] });
    expect(resumenFilas(b.filas)).toEqual([["e1", "2024-03-11", "1000.5", "yahoo", true, "NO_VERIFICADO", null, null, null]]);
    expect(b.llamadas.crear).toBe(1);
  });

  it("NUEVO con certificación de A&V de ese día: la verificación de siempre (VERIFICADO si difiere ≤ 1 %)", async () => {
    const b = preparar({ referencias: [{ instrumentoId: "e1", fechaCorte: utc("2024-03-11"), precioValoracion: "1000" }] });
    await guardar(b, [especie([cierre("2024-03-11", "1005")])], [cierre("2024-03-11", "1005")]);
    expect(b.filas).toHaveLength(1);
    expect(b.filas[0]).toMatchObject({ estado: "VERIFICADO", fuenteReferencia: "certificacion:2024-03-11" });
    expect(b.filas[0]!.desviacionPct?.toString()).toBe("0.5");
  });

  it("IGUAL: un yahoo vigente con el mismo precio → no toca nada, ni re-verifica (aunque ahora haya certificación)", async () => {
    const previa = filaFalsa("p1", "e1", "2024-03-11", "1000.5");
    const b = preparar({ previas: [previa], referencias: [{ instrumentoId: "e1", fechaCorte: utc("2024-03-11"), precioValoracion: "1000" }] });
    const antes = resumenFilas(b.filas);
    const r = await guardar(b, [especie([cierre("2024-03-11", "1000.5")])], [cierre("2024-03-11", "1000.5")]);
    expect(r.clasificaciones).toEqual({ ...CERO, IGUAL: 1 });
    expect(resumenFilas(b.filas)).toEqual(antes);
    expect(b.llamadas.crear).toBe(0);
    expect(b.updateMany).not.toHaveBeenCalled();
  });

  it("DIFIERE: un yahoo vigente con otro precio → no toca y lo cuenta (D7: nunca pisa un cierre existente)", async () => {
    const b = preparar({ previas: [filaFalsa("p1", "e1", "2024-03-11", "1000.5")] });
    const antes = resumenFilas(b.filas);
    const r = await guardar(b, [especie([cierre("2024-03-11", "1234")])], [cierre("2024-03-11", "1234")]);
    expect(r.clasificaciones).toEqual({ ...CERO, DIFIERE: 1 });
    expect(resumenFilas(b.filas)).toEqual(antes);
    expect(b.llamadas.crear).toBe(0);
    expect(b.updateMany).not.toHaveBeenCalled();
  });

  it("OTRA_FUENTE: un vigente de otra fuente → no toca", async () => {
    const b = preparar({ previas: [{ ...filaFalsa("p1", "e1", "2024-03-11", "1000.5"), fuente: "bvc" }] });
    const antes = resumenFilas(b.filas);
    const r = await guardar(b, [especie([cierre("2024-03-11", "1000.5")])], [cierre("2024-03-11", "1000.5")]);
    expect(r.clasificaciones).toEqual({ ...CERO, OTRA_FUENTE: 1 });
    expect(resumenFilas(b.filas)).toEqual(antes);
    expect(b.llamadas.crear).toBe(0);
  });

  it("RETIRADO: una fila retirada → no la resucita ni inserta otra", async () => {
    const retirada: FilaFalsa = { ...filaFalsa("p1", "e1", "2024-03-11", "1000.5"), reemplazadoEn: new Date("2024-05-01T00:00:00Z") };
    const b = preparar({ previas: [retirada] });
    const antes = resumenFilas(b.filas);
    const r = await guardar(b, [especie([cierre("2024-03-11", "1000.5")])], [cierre("2024-03-11", "1000.5")]);
    expect(r.clasificaciones).toEqual({ ...CERO, RETIRADO: 1 });
    expect(resumenFilas(b.filas)).toEqual(antes);
    expect(b.llamadas.crear).toBe(0);
    expect(b.filas[0]!.reemplazadoEn).toEqual(new Date("2024-05-01T00:00:00Z"));
  });

  it("un vigente de otra fuente pesa más que una fila retirada del mismo día (OTRA_FUENTE, no RETIRADO)", async () => {
    const retirada: FilaFalsa = { ...filaFalsa("p1", "e1", "2024-03-11", "999"), reemplazadoEn: new Date("2024-05-01T00:00:00Z") };
    const b = preparar({ previas: [retirada, { ...filaFalsa("p2", "e1", "2024-03-11", "1000"), fuente: "bvc" }] });
    const r = await guardar(b, [especie([cierre("2024-03-11", "1000")])], [cierre("2024-03-11", "1000")]);
    expect(r.clasificaciones).toEqual({ ...CERO, OTRA_FUENTE: 1 });
  });

  it("las cinco juntas en una corrida: cada día su clase, las cuatro filas previas intactas y updateMany jamás se llama", async () => {
    const previas: FilaFalsa[] = [
      filaFalsa("p1", "e1", "2024-03-11", "1000"),
      filaFalsa("p2", "e1", "2024-03-12", "1000"),
      { ...filaFalsa("p3", "e1", "2024-03-13", "1000"), fuente: "bvc" },
      { ...filaFalsa("p4", "e1", "2024-03-14", "1000"), reemplazadoEn: new Date("2024-05-01T00:00:00Z") },
    ];
    const b = preparar({ previas });
    const antes = resumenFilas(b.filas);
    const cierres = [cierre("2024-03-11", "1000"), cierre("2024-03-12", "2000"), cierre("2024-03-13", "1000"), cierre("2024-03-14", "1000"), cierre("2024-03-15", "1000")];
    const r = await guardar(b, [especie(cierres)], cierres);
    expect(r.clasificaciones).toEqual({ IGUAL: 1, DIFIERE: 1, OTRA_FUENTE: 1, RETIRADO: 1, NUEVO: 1 });
    expect(resumenFilas(b.filas.slice(0, 4))).toEqual(antes);
    expect(b.filas).toHaveLength(5);
    expect(b.updateMany).not.toHaveBeenCalled();
  });

  it("una especie no toca los días de otra", async () => {
    const b = preparar({ previas: [filaFalsa("p1", "e2", "2024-03-11", "50")] });
    const r = await guardar(b, [especie([cierre("2024-03-11", "1000")])], [cierre("2024-03-11", "1000")]);
    expect(r.clasificaciones).toEqual({ ...CERO, NUEVO: 1 });
    expect(b.filas).toHaveLength(2);
  });
});

describe("guardarHistoria · las omisiones (se cuentan, nunca retiran)", () => {
  it("HORARIO, NO_HABIL, SIN_NEGOCIACION y SIN_CALENDARIO se cuentan cada una y no se guardan", async () => {
    const b = preparar({ calendario: [{ dia: utc("2024-01-01"), esHabil: false }] });
    const cierres = [
      cierre("2024-06-01", "10"), // hoy sábado: aún no definitiva ni hábil → HORARIO (primero en el orden)
      cierre("2024-01-01", "11"), // festivo del calendario
      cierre("2024-03-09", "12"), // sábado
      cierre("2024-03-12", "13", 0), // volumen 0
      cierre("2023-03-13", "14"), // lunes de un año sin calendario
    ];
    const r = await guardar(b, [especie(cierres)], cierres, true, new Date("2024-06-01T15:00:00Z"));
    expect(r.omitidas).toEqual({ HORARIO: 1, NO_HABIL: 2, SIN_NEGOCIACION: 1, SIN_CALENDARIO: 1 });
    expect(r.clasificaciones).toEqual(CERO);
    expect(b.filas).toEqual([]);
  });

  it("la barra de hoy antes de la hora es HORARIO", async () => {
    const b = preparar();
    const r = await guardar(b, [especie([cierre("2024-03-15", "10")])], [cierre("2024-03-15", "10")], true, new Date("2024-03-15T19:00:00Z"));
    expect(r.omitidas.HORARIO).toBe(1);
    expect(b.filas).toEqual([]);
  });

  it("nunca retira: un vigente sobre un día no hábil o sin negociación sigue vigente, y updateMany no se llama", async () => {
    const b = preparar({ previas: [filaFalsa("p1", "e1", "2024-01-01", "10"), filaFalsa("p2", "e1", "2024-03-12", "10")], calendario: [{ dia: utc("2024-01-01"), esHabil: false }] });
    const r = await guardar(b, [especie([cierre("2024-01-01", "10"), cierre("2024-03-12", "10", 0)])], [cierre("2024-01-01", "10"), cierre("2024-03-12", "10", 0)]);
    expect(r.omitidas).toMatchObject({ NO_HABIL: 1, SIN_NEGOCIACION: 1 });
    expect(b.filas.map((f) => f.reemplazadoEn)).toEqual([null, null]);
    expect(b.updateMany).not.toHaveBeenCalled();
  });

  it("volumen null en un día hábil se guarda (Yahoo no siempre lo trae)", async () => {
    const b = preparar();
    const r = await guardar(b, [especie([cierre("2024-03-11", "10", null)])], [cierre("2024-03-11", "10", null)]);
    expect(r.clasificaciones.NUEVO).toBe(1);
  });
});

describe("guardarHistoria · ensayo, idempotencia y carreras", () => {
  const dias = [cierre("2024-03-11", "1000"), cierre("2024-03-12", "1001"), cierre("2024-03-13", "1002")];

  it("el ensayo da los mismos conteos que aplicar y no escribe nada", async () => {
    const previas = [filaFalsa("p1", "e1", "2024-03-11", "1000")];
    const ensayo = preparar({ previas });
    const aplicado = preparar({ previas });
    const re = await guardar(ensayo, [especie(dias)], dias, false);
    const ra = await guardar(aplicado, [especie(dias)], dias, true);
    expect(re).toEqual(ra);
    expect(re.clasificaciones).toEqual({ ...CERO, IGUAL: 1, NUEVO: 2 });
    expect(ensayo.llamadas.crear).toBe(0);
    expect(ensayo.filas).toHaveLength(1);
    expect(aplicado.filas).toHaveLength(3);
  });

  it("aplicar dos veces: la segunda da NUEVO = 0 y todo IGUAL, sin escribir", async () => {
    const b = preparar();
    await guardar(b, [especie(dias)], dias);
    const segunda = await guardar(b, [especie(dias)], dias);
    expect(segunda.clasificaciones).toEqual({ ...CERO, IGUAL: 3 });
    expect(b.filas).toHaveLength(3);
    expect(b.llamadas.crear).toBe(3);
  });

  it("cada barra se guarda en su transacción, con los plazos de siempre", async () => {
    const b = preparar();
    await guardar(b, [especie(dias)], dias);
    expect(b.llamadas.opcionesTx).toHaveLength(3);
    for (const o of b.llamadas.opcionesTx) expect(o).toEqual({ timeout: 15_000, maxWait: 10_000 });
  });

  it("lee el calendario una sola vez por corrida", async () => {
    const b = preparar();
    await guardar(b, [especie(dias), especie(dias, "e2")], dias);
    expect(b.llamadas.calendario).toBe(1);
  });

  it("P2002 del índice parcial (otra corrida insertó el día entre la lectura y la inserción): relee, clasifica y no falla", async () => {
    const b = preparar();
    const original = b.db.precioCierre.create.bind(b.db.precioCierre);
    let primera = true;
    vi.spyOn(b.db.precioCierre, "create").mockImplementation((async (args: Parameters<typeof original>[0]) => {
      if (primera) {
        primera = false;
        b.filas.push(filaFalsa("otra", "e1", "2024-03-11", "1000"));
        throw Object.assign(new Error("choque ficticio"), { code: "P2002" });
      }
      return original(args);
    }) as unknown as typeof original);
    const r = await guardar(b, [especie([cierre("2024-03-11", "1000")])], [cierre("2024-03-11", "1000")]);
    expect(r.fallidas).toEqual([]);
    expect(r.clasificaciones).toEqual({ ...CERO, IGUAL: 1 });
    expect(b.filas).toHaveLength(1);
  });

  it("un error que no es una carrera deja esa barra como GUARDADO_ERROR (solo el nombre del error) y las demás siguen", async () => {
    const b = preparar();
    const original = b.db.precioCierre.create.bind(b.db.precioCierre);
    let n = 0;
    vi.spyOn(b.db.precioCierre, "create").mockImplementation((async (args: Parameters<typeof original>[0]) => {
      n += 1;
      if (n === 1) throw new Prisma.PrismaClientValidationError("valor 1000 de FICTA", { clientVersion: "x" });
      return original(args);
    }) as unknown as typeof original);
    const r = await guardar(b, [especie(dias)], dias);
    expect(r.clasificaciones.NUEVO).toBe(2);
    expect(r.fallidas).toEqual([{ instrumentoId: "e1", codigo: "GUARDADO_ERROR", detalle: "PrismaClientValidationError", barrasGuardadas: 2, barrasFallidas: 1 }]);
    expect(JSON.stringify(r)).not.toContain("FICTA");
  });

  it("una especie cuyo traer lanza o responde con un código no escribe nada y se informa; las otras siguen", async () => {
    const b = preparar();
    const lanza: EspecieAGuardar = { instrumentoId: "e1", traer: async () => { throw new Error("base caída ficticia"); } };
    const codigo: EspecieAGuardar = { instrumentoId: "e3", traer: async () => ({ ok: false, codigo: "SIMBOLO_DISTINTO" }) };
    const r = await guardar(b, [lanza, codigo, especie(dias, "e2")], dias);
    expect(r.especies).toBe(3);
    expect(r.fallidas).toEqual([
      { instrumentoId: "e1", codigo: "GUARDADO_ERROR", detalle: "Error", barrasGuardadas: 0, barrasFallidas: 0 },
      { instrumentoId: "e3", codigo: "SIMBOLO_DISTINTO", barrasGuardadas: 0, barrasFallidas: 0 },
    ]);
    expect(r.clasificaciones.NUEVO).toBe(3);
    expect(b.filas.every((f) => f.instrumentoId === "e2")).toBe(true);
  });
});
