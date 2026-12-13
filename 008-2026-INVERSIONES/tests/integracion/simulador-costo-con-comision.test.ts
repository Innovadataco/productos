// Candado de COMPORTAMIENTO del simulador (hallazgo 15, M1): lo que `leerPosiciones` y `analizarSimulacion` reciben de la base (la ruta real del
// servidor, sin dobles) es el costo CON la comisión de compra, no el del tablero sin ella. Si una lectura vuelve a tomar `costoVivo` (o pierde el
// `conComision: true`), el valor cambia y esta prueba falla, la escriba como la escriba el código (a diferencia del candado textual).
// Datos INVENTADOS (.ficticio.). Fechas: la historia de cierres es de 2019-2020 (no mueve la fecha de referencia del tablero, 16-nov-2027; mismo
// patrón de proyecciones.test.ts) y las órdenes van en diciembre de 2027. La base es compartida: todo se busca por el nemotécnico de esta corrida.
// Cuenta a mano: compra 100 a 1.000 (comisión 150) y compra 50 a 1.200 (comisión 90); venta de 120 (FIFO: 100 del primero y 20 del segundo).
// Quedan 30 del segundo: costo SIN comisión 30 × 1.200 = 36.000; comisión que queda 90 × 30 / 50 = 54; CON comisión 36.054; promedio con comisión
// 36.054 / 30 = 1.201,8 (sin comisión: 1.200). Con el precio 1.500: sin vender (1.500 − 1.201,8) / 1.201,8 = 24,8128 % (sin comisión sería 25 %).
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importarArchivoTrii } from "@/importacion/trii/importar";
import { construirLotes } from "@/lotes/construir";
import { analizarSimulacion } from "@/operar/pantalla/analisis";
import { leerPosiciones } from "@/operar/pantalla/leer";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const NEMO = `SC${corrida}`;
const DIA_MS = 86_400_000;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const ORD = "Fecha y hora,Símbolo de la acción,Tipo de orden,Estado,Acciones completadas,Acciones pendientes,Precio por acción,Total invertido,Valor comisión,Total estimado\n";
const HOY = new Date("2027-12-31T00:00:00Z");
let duenoId = "";
let instrumentoId = "";

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-sc-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  const filas = [
    `"14 dic 2027, 10:00 a. m.",${NEMO},Compra,Aprobado,100,0,1000.0,100000.0,150.0,100150.0`,
    `"15 dic 2027, 10:00 a. m.",${NEMO},Compra,Aprobado,50,0,1200.0,60000.0,90.0,60090.0`,
    `"16 dic 2027, 10:00 a. m.",${NEMO},Venta,Aprobado,120,0,1500.0,180000.0,5.0,179995.0`,
  ];
  await importarArchivoTrii(db, { nombreArchivo: "sc.ficticio.csv", contenido: new TextEncoder().encode(ORD + filas.join("\n") + "\n"), usuarioId: duenoId });
  await construirLotes(db);
  instrumentoId = (await db.instrumento.findFirstOrThrow({ where: { nemotecnico: NEMO } })).id;
  // 420 ruedas de lunes a viernes desde el 2-ene-2019: historia de sobra (250 días y 12 meses) para los datos de la especie.
  const dias: Date[] = [];
  for (let d = new Date("2019-01-02T00:00:00Z"); dias.length < 420; d = new Date(d.getTime() + DIA_MS)) if (d.getUTCDay() % 6 !== 0) dias.push(d);
  await db.precioCierre.createMany({
    data: dias.map((fecha, j) => ({ instrumentoId, fecha, precio: D((1237.41 + 0.37 * j + 5.3 * Math.sin(j)).toFixed(2)), fuente: "yahoo", estado: "NO_VERIFICADO" as const, traidoEn: new Date("2027-12-30T02:00:00Z") })),
  });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("el simulador lee el costo CON comisión de compra, de la base real", () => {
  it("leerPosiciones: el costo vivo con comisión de la especie es 36054 (el de sin comisión sería 36000)", async () => {
    const p = (await leerPosiciones(db)).find((x) => x.instrumentoId === instrumentoId);
    expect(p?.cantidad).toBe(30n);
    expect(p?.costoVivoConComision?.toString()).toBe("36054");
  });

  it("analizarSimulacion: el costo promedio de los datos de la especie es 1201,8 y lo ganado o perdido sin vender 24,8128 % (no 1200 ni 25 %)", async () => {
    const a = await analizarSimulacion(db, {
      hoy: HOY, ahora: new Date("2027-12-31T15:00:00Z"), usuarioId: duenoId, instrumentoId, cantidadDespues: 20n, reglas: [],
      caja: { antes: D("987654.32"), despues: D("999654.32") }, precioLimite: D(1500), precioActual: D(1500), conEspecie: true,
    });
    const d = a.especie?.datos;
    if (d === undefined || (d.estado !== "OK" && d.estado !== "CON_EVENTO")) throw new Error(`se esperaba la historia de la especie, llegó ${d?.estado}`);
    expect(d.costoPromedio?.toString()).toBe("1201.8");
    expect(d.sinVenderPct?.toFixed(4)).toBe("24.8128");
  });
});
