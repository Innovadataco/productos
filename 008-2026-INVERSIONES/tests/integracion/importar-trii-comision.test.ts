// Integración de INV-SPEC-28 (F2) contra la base de PRUEBAS: el importador de dividendos de Trii crea, en la misma
// transacción de la carga, el ajuste de caja con la comisión ESTIMADA (regla 1,19 %, mínimo 238). Datos inventados.
// - un dividendo ORDINARIO nuevo que supera el mínimo crea su ajuste (monto, fecha, fuente, referencia, creador);
// - la fracción de escisión y los valores que no superan el mínimo no llevan ajuste y se CUENTAN aparte (solo conteos);
// - reimportar no duplica; un fallo a mitad de la carga no deja ni dividendo ni ajuste;
// - la caja al corte (src/conciliacion/esperado.ts, sin cambios) cambia exactamente por el ajuste.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MOTIVO_COMISION_ESTIMADA } from "@/importacion/trii/comision-trii";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { cajaAlCorte, ordenesAlCorte } from "@/conciliacion/esperado";

// El fallo a mitad de la carga se provoca en la regla (pura): sin tocarla, todas las pruebas usan la real.
const gancho = vi.hoisted(() => ({ llamadas: 0, falloEn: 0, monedaNoCop: false }));
vi.mock("@/importacion/trii/comision-trii", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/importacion/trii/comision-trii")>();
  return {
    ...original,
    comisionEstimadaTrii: (valor: Prisma.Decimal, moneda: string) => {
      gancho.llamadas += 1;
      if (gancho.llamadas === gancho.falloEn) {
        if (gancho.monedaNoCop) throw new original.ErrorComisionTrii("MONEDA_NO_COP");
        throw new Error("fallo simulado de la regla");
      }
      return original.comisionEstimadaTrii(valor, moneda);
    },
  };
});

const db = new PrismaClient();
let duenoId = "";
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const nemo = (base: string) => `${base}${corrida}`.replace(/[^A-Z0-9]/g, "").slice(0, 20);
const csv = (texto: string) => new TextEncoder().encode(texto);
const importar = (nombreArchivo: string, contenido: Uint8Array) => importarArchivoTrii(db, { nombreArchivo, contenido, usuarioId: duenoId });
const DIVIDENDOS = "Fecha y hora,Ticker,Estado,Valor total\n";
const ORDENES =
  "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

const ajustesDe = (dividendoId: string) => db.ajusteCaja.findMany({ where: { referenciaEvidencia: `dividendo:${dividendoId}` } });
const dividendosDe = (nemotecnico: string) => db.dividendo.findMany({ where: { instrumento: { nemotecnico } }, orderBy: { fechaPago: "asc" } });

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-comision-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
});

beforeEach(() => {
  gancho.llamadas = 0;
  gancho.falloEn = 0;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("el dividendo ordinario nuevo crea su ajuste estimado", () => {
  it("monto −descuento, fecha de pago, categoría, fuente INFERIDO, referencia al dividendo y creador de la carga", async () => {
    const n = nemo("CA");
    const r = await importar("com-a.ficticio.csv", csv(`${DIVIDENDOS}2026-04-15,${n},,10000.0\n2026-07-16,${n},,100000.0\n`));
    expect(r).toMatchObject({ estado: "CARGADO", filasNuevas: 2, comisionesEstimadas: 2, comisionesOmitidasFraccion: 0, comisionesOmitidasMinimo: 0 });

    const [chico, grande] = await dividendosDe(n);
    const [ajusteChico] = await ajustesDe(chico!.id);
    expect(await ajustesDe(chico!.id)).toHaveLength(1);
    expect(ajusteChico).toMatchObject({
      categoria: "COMISION_DIVIDENDO_TRII", fuente: "INFERIDO", motivo: MOTIVO_COMISION_ESTIMADA,
      referenciaEvidencia: `dividendo:${chico!.id}`, creadoPorId: duenoId, moneda: "COP", eventoId: null,
    });
    expect(ajusteChico!.monto.toString()).toBe("-238"); // 10000 × 1,19 % = 119 → rige el mínimo
    expect(ajusteChico!.fecha.toISOString().slice(0, 10)).toBe("2026-04-15");

    const [ajusteGrande] = await ajustesDe(grande!.id);
    expect(ajusteGrande!.monto.toString()).toBe("-1190"); // 100000 × 1,19 %
    expect(ajusteGrande!.fecha.toISOString().slice(0, 10)).toBe("2026-07-16");
  });

  it("el motivo es fijo y no lleva cifras ni nombres del dividendo", () => {
    expect(MOTIVO_COMISION_ESTIMADA).toBe("Comisión de dividendo de Trii estimada con la regla (1,19 %, mínimo 238) · pendiente de real");
  });

  it("el ajuste se crea en la misma carga: el dividendo y su ajuste existen juntos, uno por dividendo", async () => {
    const n = nemo("CB");
    await importar("com-b.ficticio.csv", csv(`${DIVIDENDOS}2026-04-15,${n},,10000.0\n2026-05-15,${n},,20000.0\n2026-06-15,${n},,30000.0\n`));
    const dividendos = await dividendosDe(n);
    expect(dividendos).toHaveLength(3);
    for (const d of dividendos) expect(await ajustesDe(d.id)).toHaveLength(1);
    expect((await ajustesDe(dividendos[2]!.id))[0]!.monto.toString()).toBe("-357"); // 30000 × 1,19 %
  });
});

describe("lo que no se estima se cuenta aparte y no deja ajuste", () => {
  it("la fracción de escisión no lleva ajuste y se cuenta como omitida por fracción", async () => {
    const nDestino = nemo("DEC");
    const origen = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: nemo("ORC"), nombre: "Origen ficticio" } });
    const destino = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: nDestino, nombre: "Destino ficticio" } });
    await db.eventoCorporativo.create({
      data: { tipo: "ESCISION", fecha: dia("2025-02-26"), origenId: origen.id, destinoId: destino.id, fechaPagoFraccion: dia("2025-03-08"), nota: "ficticia" },
    });
    const r = await importar("com-fr.ficticio.csv", csv(`${DIVIDENDOS}2025-03-08,${nDestino},,50000.0\n2025-04-15,${nDestino},,50000.0\n`));
    expect(r).toMatchObject({ estado: "CARGADO", comisionesEstimadas: 1, comisionesOmitidasFraccion: 1, comisionesOmitidasMinimo: 0 });
    const [fraccion, ordinario] = await dividendosDe(nDestino);
    expect(fraccion!.tipo).toBe("FRACCION_ESCISION");
    expect(await ajustesDe(fraccion!.id)).toHaveLength(0);
    expect(await ajustesDe(ordinario!.id)).toHaveLength(1);
  });

  it("un valor que no supera el mínimo (238 o menos) no lleva ajuste y se cuenta como omitido por mínimo", async () => {
    const n = nemo("CM");
    const r = await importar("com-min.ficticio.csv", csv(`${DIVIDENDOS}2026-04-15,${n},,238.0\n2026-05-15,${n},,100.0\n2026-06-15,${n},,238.01\n`));
    expect(r).toMatchObject({ estado: "CARGADO", filasNuevas: 3, comisionesEstimadas: 1, comisionesOmitidasFraccion: 0, comisionesOmitidasMinimo: 2 });
    const [igual, menor, apenas] = await dividendosDe(n);
    expect(await ajustesDe(igual!.id)).toHaveLength(0);
    expect(await ajustesDe(menor!.id)).toHaveLength(0);
    const [ajuste] = await ajustesDe(apenas!.id); // 238,01 − 238 = 0,01: el neto sigue siendo positivo
    expect(ajuste!.monto.toString()).toBe("-238");
  });

  it("los archivos de caja y de órdenes no crean ajustes y sus conteos de comisión son 0", async () => {
    const n = nemo("CO");
    const antes = await db.ajusteCaja.count({ where: { categoria: "COMISION_DIVIDENDO_TRII" } });
    const r = await importar("com-ord.ficticio.csv", csv(`${ORDENES}"12 feb 2026, 10:00 a. m.",${n},Compra,Aprobado,5,0,10.0,50.0,1.0,51.0\n`));
    expect(r).toMatchObject({ estado: "CARGADO", comisionesEstimadas: 0, comisionesOmitidasFraccion: 0, comisionesOmitidasMinimo: 0 });
    expect(await db.ajusteCaja.count({ where: { categoria: "COMISION_DIVIDENDO_TRII" } })).toBe(antes);
  });
});

describe("reimportar no duplica los ajustes", () => {
  it("el mismo archivo otra vez: 0 filas nuevas, 0 estimadas y un solo ajuste por dividendo", async () => {
    const n = nemo("CR");
    const contenido = csv(`${DIVIDENDOS}2026-04-15,${n},,10000.0\n2026-05-15,${n},,50000.0\n`);
    const primera = await importar("com-r1.ficticio.csv", contenido);
    const segunda = await importar("com-r2.ficticio.csv", contenido);
    expect(primera.comisionesEstimadas).toBe(2);
    expect(segunda).toMatchObject({ estado: "CARGADO", filasNuevas: 0, filasRepetidas: 2, comisionesEstimadas: 0, comisionesOmitidasFraccion: 0, comisionesOmitidasMinimo: 0 });
    const dividendos = await dividendosDe(n);
    for (const d of dividendos) expect(await ajustesDe(d.id)).toHaveLength(1);
    expect(await db.ajusteCaja.count({ where: { referenciaEvidencia: { in: dividendos.map((d) => `dividendo:${d.id}`) } } })).toBe(2);
  });

  it("una exportación solapada solo crea el ajuste de la fila nueva", async () => {
    const n = nemo("CS");
    await importar("com-s1.ficticio.csv", csv(`${DIVIDENDOS}2026-04-15,${n},,10000.0\n`));
    const solapada = await importar("com-s2.ficticio.csv", csv(`${DIVIDENDOS}2026-04-15,${n},,10000.0\n2026-05-15,${n},,10000.0\n`));
    expect(solapada).toMatchObject({ filasNuevas: 1, filasRepetidas: 1, comisionesEstimadas: 1 });
    const dividendos = await dividendosDe(n);
    expect(dividendos).toHaveLength(2);
    for (const d of dividendos) expect(await ajustesDe(d.id)).toHaveLength(1);
  });
});

describe("un fallo a mitad de la carga no deja ni dividendo ni ajuste", () => {
  it("si la segunda fila falla, la primera (ya con su dividendo y su ajuste) se deshace completa", async () => {
    const n = nemo("CF");
    const ajustesAntes = await db.ajusteCaja.count({ where: { categoria: "COMISION_DIVIDENDO_TRII" } });
    gancho.falloEn = 2; // la regla se aplica a la 1.ª fila y revienta en la 2.ª
    const r = await importar("com-fallo.ficticio.csv", csv(`${DIVIDENDOS}2026-04-15,${n},,10000.0\n2026-05-15,${n},,50000.0\n`));
    expect(gancho.llamadas).toBe(2);
    expect(r).toMatchObject({ estado: "RECHAZADO", filasNuevas: 0, comisionesEstimadas: 0, comisionesOmitidasFraccion: 0, comisionesOmitidasMinimo: 0 });
    expect(await db.dividendo.count({ where: { instrumento: { nemotecnico: n } } })).toBe(0);
    expect(await db.instrumento.count({ where: { nemotecnico: n } })).toBe(0);
    expect(await db.ajusteCaja.count({ where: { categoria: "COMISION_DIVIDENDO_TRII" } })).toBe(ajustesAntes);
  });

  it("una moneda que la regla no admite rechaza el archivo con SU código (MONEDA_NO_COP), no con BASE_ERROR, y no deja nada", async () => {
    const n = nemo("CMX");
    const ajustesAntes = await db.ajusteCaja.count({ where: { categoria: "COMISION_DIVIDENDO_TRII" } });
    gancho.falloEn = gancho.llamadas + 1;
    gancho.monedaNoCop = true;
    try {
      const r = await importar("com-moneda.ficticio.csv", csv(`${DIVIDENDOS}2026-04-15,${n},,10000.0\n`));
      expect(r.estado).toBe("RECHAZADO");
      expect(r.errores.map((e) => e.codigo)).toEqual(["MONEDA_NO_COP"]);
    } finally {
      gancho.falloEn = 0;
      gancho.monedaNoCop = false;
    }
    expect(await db.dividendo.count({ where: { instrumento: { nemotecnico: n } } })).toBe(0);
    expect(await db.ajusteCaja.count({ where: { categoria: "COMISION_DIVIDENDO_TRII" } })).toBe(ajustesAntes);
  });

  it("tras el fallo, el mismo archivo se importa completo y deja un ajuste por dividendo", async () => {
    const n = nemo("CG");
    const contenido = csv(`${DIVIDENDOS}2026-04-15,${n},,10000.0\n2026-05-15,${n},,50000.0\n`);
    gancho.falloEn = 2;
    expect((await importar("com-fallo2.ficticio.csv", contenido)).estado).toBe("RECHAZADO");
    gancho.falloEn = 0;
    gancho.llamadas = 0;
    expect(await importar("com-fallo2.ficticio.csv", contenido)).toMatchObject({ estado: "CARGADO", filasNuevas: 2, comisionesEstimadas: 2 });
    for (const d of await dividendosDe(n)) expect(await ajustesDe(d.id)).toHaveLength(1);
  });
});

describe("la caja al corte cambia exactamente por el ajuste (esperado.ts sin cambios)", () => {
  // Una compra del 14-abr-2026 opera ese día y liquida el 16-abr: el corte del 15 las separa (operado ≠ liquidado).
  const CORTES = [
    { etiqueta: "anterior a la fecha de pago", corte: "2026-04-14", cuenta: false },
    { etiqueta: "el mismo día del pago", corte: "2026-04-15", cuenta: true },
    { etiqueta: "posterior al pago", corte: "2026-04-20", cuenta: true },
  ] as const;

  async function cajas(corte: Date) {
    return cajaAlCorte(db, corte, [], await ordenesAlCorte(db, corte));
  }

  it("con ajuste − sin ajuste = el ajuste, exacto, en liquidado y en operado, a un corte anterior, el del pago y uno posterior", async () => {
    const orden = nemo("CZ");
    const dividendo = nemo("CY");
    await importar("com-caja-ord.ficticio.csv", csv(`${ORDENES}"14 abr 2026, 10:00 a. m.",${orden},Compra,Aprobado,10,0,100.0,1000.0,1.0,1001.0\n`));
    const antes = await Promise.all(CORTES.map((c) => cajas(dia(c.corte))));

    const valor = D("10000");
    const r = await importar("com-caja-div.ficticio.csv", csv(`${DIVIDENDOS}2026-04-15,${dividendo},,${valor}\n`));
    expect(r.comisionesEstimadas).toBe(1);
    const [div] = await dividendosDe(dividendo);
    const [ajuste] = await ajustesDe(div!.id);
    expect(ajuste!.monto.toString()).toBe("-238");
    const despues = await Promise.all(CORTES.map((c) => cajas(dia(c.corte))));

    for (const [i, c] of CORTES.entries()) {
      // «sin ajuste» = lo que había antes más el dividendo (si ya se había pagado); la diferencia es el ajuste y nada más.
      for (const campo of ["liquidado", "operado"] as const) {
        const sinAjuste = D(antes[i]![campo]).add(c.cuenta ? valor : 0);
        const esperado = c.cuenta ? ajuste!.monto : D(0);
        expect({ corte: c.etiqueta, campo, diferencia: D(despues[i]![campo]).sub(sinAjuste).toString() }).toEqual({ corte: c.etiqueta, campo, diferencia: esperado.toString() });
      }
    }
    // El corte del pago separa lo operado de lo liquidado: la compra aún no liquida, pero sí opera.
    expect(D(despues[1]!.operado).sub(despues[1]!.liquidado).toString()).toBe("-1001");
  });
});
