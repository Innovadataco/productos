// El riesgo y los puntos para revisar del TABLERO (BORRADO de /analisis; src/app/tablero/riesgo/datos.ts) contra la base de PRUEBAS: órdenes ficticias importadas con el
// importador de Trii, lotes armados a mano (como operar/informe.test.ts), cierres ficticios y un fondo FIC con su ajuste
// de caja y su valor de unidad. La base la comparten todos los archivos, en un orden que no se garantiza: la prueba
// elige su «hoy» a partir de lo que ya hay (nada posterior queda fuera de la historia) y solo afirma sobre lo suyo
// (AN<corrida>*). Órdenes y el aporte al fondo en diciembre de 2027 (el año sembrado del calendario; después de los cortes
// de los demás archivos); cierres y valor de unidad en 2020. Datos inventados.
import { Prisma, PrismaClient } from "@prisma/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { importarArchivoTrii } from "@/importacion/trii/importar";

const exigirSesion = vi.hoisted(() => vi.fn());
vi.mock("@/auth/sesion", () => ({ exigirSesion }));

// El tablero trae el botón «Analizar con IA» si el interruptor de config_ia está encendido: su useRouter pide el router de Next.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { datosDeRiesgo } from "@/app/tablero/riesgo/datos";
import type { VistaRiesgo } from "@/app/tablero/riesgo/vista";
import { calendarioConRespaldo } from "@/app/_comun/calendario-con-respaldo";
import Inicio from "@/app/page";
import { obtenerResumen } from "@/tablero/datos";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const NEMO = { a: `AN${corrida}A`, b: `AN${corrida}B` } as const;
const FONDO = `Fondo ficticio de análisis ${corrida}`;
const ENCABEZADO = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado";
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
// Cierres y valor de unidad de 2020: antes de 2022 y sin mover la fecha de referencia del tablero de los demás archivos
// (tablero.test.ts la fija en el 16-nov-2027); dentro de la ventana de ANIOS_HISTORIA_MAX años de la historia.
const DIAS_CIERRE = ["2020-03-16", "2020-03-17", "2020-03-18", "2020-03-19", "2020-03-20"];
const VALOR_UNIDAD_DIA = "2020-03-18";
let hoy = dia("2027-12-17");
let vista: VistaRiesgo | null;

const orden = (nemo: string, cantidad: number, precio: string) => {
  const total = new Prisma.Decimal(precio).mul(cantidad).toFixed(2);
  return `"6 dic 2027, 10:00 a. m.",${nemo},Compra,Aprobado,${cantidad}/${cantidad},0,${precio},${total},0,${total}`;
};

async function sembrar(duenoId: string): Promise<void> {
  const csv = [ENCABEZADO, orden(NEMO.a, 37, "4296.37"), orden(NEMO.b, 113, "1165.59"), ""].join("\n");
  const r = await importarArchivoTrii(db, { nombreArchivo: `ordenes-analisis-${corrida}.ficticio.csv`, contenido: new TextEncoder().encode(csv), usuarioId: duenoId });
  if (r.estado !== "CARGADO") throw new Error(`Las órdenes quedaron ${r.estado}`);
  for (const [k, nemo] of Object.entries(NEMO)) {
    const o = await db.orden.findFirstOrThrow({ where: { instrumento: { nemotecnico: nemo }, lado: "COMPRA" } });
    await db.lote.create({
      data: {
        instrumentoId: o.instrumentoId, origen: "COMPRA", ordenId: o.id, fuenteCosto: "TRII_ORDEN", fechaCompra: o.fechaOperacion, fechaLiquidacion: o.fechaLiquidacion,
        cantidad: o.cantidadCompletada, costoUnitario: o.precioUnitario, costoTotal: o.totalInvertido, comision: o.comision,
      },
    });
    const base = k === "a" ? 4313.71 : 1171.13;
    await db.precioCierre.createMany({
      data: DIAS_CIERRE.map((d, j) => ({ instrumentoId: o.instrumentoId, fecha: dia(d), precio: new Prisma.Decimal((base + 3.17 * j).toFixed(2)), fuente: "yahoo", estado: "NO_VERIFICADO" as const })),
    });
  }
  const fondoId = (await db.instrumento.create({ data: { tipo: "FIC", codigoFic: `8${corrida}1`, nombre: FONDO } })).id;
  // Una constitución lleva su ajuste de caja APORTE_FIC de la misma fecha y con −monto (migración movimiento_fondo_reglas).
  const ajuste = await db.ajusteCaja.create({
    data: { fecha: dia("2027-12-13"), monto: new Prisma.Decimal("-3961.2273"), categoria: "APORTE_FIC", fuente: "MANUAL", motivo: "aporte ficticio", creadoPorId: duenoId },
  });
  await db.movimientoFondo.create({
    data: { fondoId, fecha: dia("2027-12-13"), unidades: new Prisma.Decimal("311.2468"), monto: new Prisma.Decimal("3961.2273"), tipo: "CONSTITUCION", fuente: "MANUAL", ajusteCajaId: ajuste.id },
  });
  await db.valorUnidadFondo.create({ data: { fondoId, fechaValor: dia(VALOR_UNIDAD_DIA), valorUnidad: new Prisma.Decimal("12.73144190") } });
}

/** «Hoy»: el día más reciente que ya hay en la base (cierres, valores de unidad, movimientos del fondo), nunca antes del de la prueba. */
async function elegirHoy(): Promise<Date> {
  const [c, v, m] = await Promise.all([
    db.precioCierre.aggregate({ where: { reemplazadoEn: null }, _max: { fecha: true } }),
    db.valorUnidadFondo.aggregate({ where: { reemplazadoEn: null }, _max: { fechaValor: true } }),
    db.movimientoFondo.aggregate({ _max: { fecha: true } }),
  ]);
  const candidatos = [hoy, c._max.fecha, v._max.fechaValor, m._max.fecha].filter((d): d is Date => d instanceof Date);
  return new Date(Math.max(...candidatos.map((d) => d.getTime())));
}

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  const dueno = await db.usuario.create({ data: { email: `dueno-an-${corrida}@ejemplo.invalid`, rol: "DUENO" } });
  await sembrar(dueno.id);
  hoy = await elegirHoy();
  const calendario = await calendarioConRespaldo(db, "prueba");
  vista = await datosDeRiesgo(db, (await obtenerResumen(db)).tablero, hoy, { ahora: new Date(hoy.getTime() + 15 * 3_600_000), calendario });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("datosDeRiesgo contra la base", () => {
  it("arma la vista con el tablero real: ninguna especie sale por su id opaco de la base ni como «una especie»", async () => {
    expect(vista).not.toBeNull();
    const visible = JSON.stringify([vista!.puntos, vista!.avisos, vista!.portafolio.concentracion, vista!.portafolio.efectos.map(({ nombre, pesos, fraccion }) => ({ nombre, pesos, fraccion })), vista!.portafolio.matriz?.nombres ?? []]);
    expect(visible).not.toContain("una especie:");
    expect(JSON.stringify(vista!.portafolio.concentracion)).toMatch(/especies? con valor/);
    // Los nombres son nemotécnicos del tablero: ningún id de la base (de todas las especies que hay) aparece en lo que se ve.
    const ids = (await db.instrumento.findMany({ select: { id: true } })).map((i) => i.id);
    expect(ids.length).toBeGreaterThan(2);
    for (const id of ids) expect(visible, id).not.toContain(id);
  });

  it("M4 · dice con qué cierres se calculó (los de la prueba son de 2020: con días hábiles de atraso) y de qué fuente", () => {
    const p = vista!.composicion.procedenciaAcciones;
    expect(p).not.toBeNull();
    expect(p!.fuentes).toContain("yahoo");
    expect(p!.masVieja.habilesAtras).toBeGreaterThan(1);
  });

  it("la concentración, la volatilidad del portafolio y cada punto con su umbral a la vista", () => {
    expect(vista!.portafolio.volatilidad).toMatch(/ %$|^sin historia suficiente$/);
    expect(vista!.puntos.every((p) => p.umbral.startsWith("umbral: "))).toBe(true);
    expect(vista!.titulos.volatilidad).toBe("Volatilidad anual de precios diarios");
  });

  it("el tablero entero, con un familiar: «Solo lectura» y la sección plegada sin nada que escriba", async () => {
    vi.useFakeTimers({ now: new Date(hoy.getTime() + 15 * 3_600_000), toFake: ["Date"] });
    try {
      exigirSesion.mockResolvedValueOnce({ id: "u-familia", rol: "FAMILIA" });
      const html = renderToStaticMarkup(await Inicio());
      expect(html).toContain("Solo lectura");
      const seccion = /<details class="riesgo"[\s\S]*?<\/details>/.exec(html)?.[0] ?? "";
      expect(seccion).toContain("Riesgo y puntos para revisar · ");
      expect(seccion).not.toMatch(/<(form|button|input|textarea|select)\b/);
      expect(seccion).not.toContain(" open");
    } finally {
      vi.useRealTimers();
    }
  });
});
