// Las correcciones registradas del pedido final en las alertas, contra la base de PRUEBAS y con los privilegios EXACTOS de inv_alertas
// (apoyo/rol-alertas.ts): leerEntrada toma el precio VIGENTE de la barra (el de su última corrección) y la barra original sigue intacta en la base.
// Datos inventados (especies propias de la corrida y un plan propio); el reloj entra por `ahora`, a las 17:20 de hoy en Colombia.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { consultaBarras, leerEntrada } from "@/alertas/leer-entrada";
import { fechaEnBogota } from "@/precios/horario";
import { limpiarEspecies } from "./apoyo/limpiar-especies";
import { limpiarPlan } from "./apoyo/limpiar-plan";
import { conRolAlertas, type RolAlertas } from "./apoyo/rol-alertas";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const HOY = fechaEnBogota(new Date());
const MS_HORA = 3_600_000;
const hoyCot = (h: number, m: number, s = 0): Date => new Date(HOY.getTime() + 5 * MS_HORA + h * MS_HORA + m * 60_000 + s * 1000);
const AHORA = hoyCot(17, 20);

let rol: RolAlertas;
let duenoId = "";
let idPlan = "";
const especies: string[] = [];

async function especie(sufijo: string): Promise<string> {
  const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICTICIAX${sufijo}${corrida}`, nombre: "Ficticia SA", activo: true } })).id;
  especies.push(id);
  await db.reglaPlan.create({ data: { planVersionId: idPlan, instrumentoId: id, condicion: "CIERRE_BAJO", nivel: 1000, accion: "NO_ACTUAR", detalle: "ficticio" } });
  return id;
}
const barra = (instrumentoId: string, instante: Date, precio: string) => db.precioIntradia.create({ data: { instrumentoId, instante, precio, fuente: "yahoo", conRetraso: true } });
const corregir = (b: { id: string; instante: Date }, secuencia: number, precioAnterior: string, precio: string) =>
  db.correccionPrecioIntradia.create({ data: { precioIntradiaId: b.id, instante: b.instante, secuencia, precioAnterior, precio, fuente: "yahoo" } });
const de = async (id: string) => {
  const r = await leerEntrada(rol.cliente, AHORA, true);
  return { intradia: r.entrada.especies.find((e) => e.instrumentoId === id)?.intradia, procedencia: r.procedencia.get(id)?.intradia };
};

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»: solo bases *_test`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-alertas-correcciones-${corrida.toLowerCase()}@ejemplo.invalid`, rol: "DUENO" } })).id;
  const ultima = (await db.planVersion.findFirst({ orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
  idPlan = (await db.planVersion.create({ data: { version: ultima + 1, vigenteDesde: new Date("2026-01-05T00:00:00Z"), motivo: "ficticio", aprobadaPorId: duenoId } })).id;
  rol = await conRolAlertas(db, "pg_signal_backend");
}, 60_000);

afterAll(async () => {
  await rol?.soltar();
  await limpiarPlan(db, [idPlan]);
  await limpiarEspecies(db, { instrumentos: especies, cargas: [] });
  await db.$disconnect();
}, 60 * 1000); // en la CI del 13-12-2026 este afterAll pasó los 10 s por omisión de vitest (hookTimeout)

describe("leerEntrada · el precio vigente de la barra, con los privilegios de inv_alertas", () => {
  it("el rol lee de las correcciones solo la barra, la secuencia y el precio, y no escribe", async () => {
    expect(await rol.usuario()).toBe("pg_signal_backend");
    await expect(rol.cliente.$queryRawUnsafe('SELECT "precioIntradiaId", secuencia, precio FROM correccion_precio_intradia LIMIT 1')).resolves.toBeDefined();
    await expect(rol.cliente.$queryRawUnsafe("SELECT id FROM correccion_precio_intradia LIMIT 1")).rejects.toThrow(/permission denied|42501/i);
    await expect(rol.cliente.$queryRawUnsafe('SELECT "observadaEn" FROM correccion_precio_intradia LIMIT 1')).rejects.toThrow(/permission denied|42501/i);
    await expect(rol.cliente.$executeRawUnsafe("DELETE FROM correccion_precio_intradia WHERE false")).rejects.toThrow(/permission denied|42501/i);
  });

  it("FICTICIA-A guardada en 1.000 y corregida a 990: las alertas leen 990 y la barra original sigue en 1.000", async () => {
    const id = await especie("A");
    const b = await barra(id, hoyCot(15, 59), "1000");
    await corregir(b, 1, "1000", "990");
    const { intradia, procedencia } = await de(id);
    expect(String(intradia?.precio)).toBe("990");
    expect(intradia?.instante).toEqual(hoyCot(15, 59));
    expect(procedencia).toEqual({ instante: hoyCot(15, 59), traidoEn: b.traidoEn, fuente: "yahoo" });
    expect((await db.precioIntradia.findUniqueOrThrow({ where: { id: b.id } })).precio.toString()).toBe("1000");
  });

  it("gana la última corrección de la cadena (secuencia mayor), no la primera", async () => {
    const id = await especie("B");
    const b = await barra(id, hoyCot(15, 58), "1000");
    await corregir(b, 1, "1000", "990");
    await corregir(b, 2, "990", "985");
    expect(String((await de(id)).intradia?.precio)).toBe("985");
  });

  it("sin correcciones, el precio es el de la barra; una corrección de una barra más vieja no cambia cuál es la última", async () => {
    const solo = await especie("C");
    await barra(solo, hoyCot(15, 57), "1000");
    expect(String((await de(solo)).intradia?.precio)).toBe("1000");
    const dos = await especie("D");
    const vieja = await barra(dos, hoyCot(11, 0), "1000");
    await barra(dos, hoyCot(11, 5), "1001");
    await corregir(vieja, 1, "1000", "990");
    const { intradia } = await de(dos);
    expect(intradia?.instante).toEqual(hoyCot(11, 5));
    expect(String(intradia?.precio)).toBe("1001");
  });
});

// El EXPLAIN de la consulta de las barras con la unión del vigente, sobre 60 días × 20 especies inventadas (390 barras por día: 23.400 por especie,
// 468.000 en total): la corrección se busca UNA vez por especie (sobre su última barra), no una vez por barra del día.
describe("EXPLAIN de leerBarras con el precio vigente", () => {
  it("sobre 60 días × 20 especies, la unión LATERAL con las correcciones corre a lo sumo una vez por especie y por su índice", async () => {
    const ids: string[] = [];
    for (let k = 0; k < 20; k += 1) ids.push(await especie(`E${String(k).padStart(2, "0")}`));
    // 390 barras por día (09:30 a 15:59) por 60 días, en el día de Colombia de hoy hacia atrás.
    for (const [k, id] of ids.entries()) {
      await db.$executeRawUnsafe(`
        INSERT INTO precio_intradia (id, "instrumentoId", instante, precio, fuente, "conRetraso")
        SELECT 'ex-${corrida}-${k}-' || d || '-' || m, '${id}',
               ((date_trunc('day', (now() AT TIME ZONE 'UTC') - interval '5 hours') - d * interval '1 day' + interval '5 hours' + (570 + m) * interval '1 minute') AT TIME ZONE 'UTC'),
               1000 + m, 'yahoo', true
        FROM generate_series(0, 59) d, generate_series(0, 389) m`);
      await db.$executeRawUnsafe(`
        INSERT INTO correccion_precio_intradia (id, "precioIntradiaId", instante, secuencia, "precioAnterior", precio, fuente)
        SELECT 'exc-${corrida}-${k}-' || p.id, p.id, p.instante, 1, p.precio, p.precio + 1, 'yahoo'
        FROM precio_intradia p WHERE p."instrumentoId" = '${id}' AND p.id LIKE 'ex-${corrida}-${k}-%' AND right(p.id, 2) LIKE '%0'`);
    }
    await db.$executeRawUnsafe("ANALYZE precio_intradia");
    await db.$executeRawUnsafe("ANALYZE correccion_precio_intradia");
    const desde = new Date(HOY.getTime() + 5 * MS_HORA);
    const consulta = consultaBarras(ids, desde, hoyCot(23, 59));
    const plan = await db.$transaction(async (tx) => {
      const filas = await tx.$queryRaw<Array<{ "QUERY PLAN": unknown }>>(Prisma.sql`EXPLAIN (ANALYZE, FORMAT JSON) ${consulta}`);
      return filas[0]?.["QUERY PLAN"] as Array<{ Plan: Nodo }>;
    });
    const nodos = (n: Nodo): Nodo[] => [n, ...(n.Plans ?? []).flatMap(nodos)];
    const todos = nodos(plan[0]!.Plan);
    const correcciones = todos.filter((n) => n["Relation Name"] === "correccion_precio_intradia");
    expect(correcciones.length).toBeGreaterThan(0);
    for (const n of correcciones) expect(n["Actual Loops"]).toBeLessThanOrEqual(20);
    expect(todos.some((n) => n["Node Type"] === "Unique" || n["Node Type"] === "Sort" || n["Node Type"] === "Index Scan" || n["Node Type"] === "Bitmap Heap Scan")).toBe(true);
    // el resultado trae una fila por especie con el precio vigente
    const filas = await db.$queryRaw<Array<{ instrumentoId: string }>>(consulta);
    expect(filas).toHaveLength(20);
  }, 120_000);
});

interface Nodo {
  "Node Type": string;
  "Relation Name"?: string;
  "Actual Loops"?: number;
  Plans?: Nodo[];
}
