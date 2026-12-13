// Las lecturas y las marcas de /alertas contra la base de PRUEBAS: la ventana de 30 días (con sus bordes), el contador de 7, el
// agrupado por día con el texto reescrito desde la evidencia, «Marcar vista» y «Marcar todas» idempotentes y solo del dueño (el
// disparador de la base rechaza a la familia aunque la ruta fallara). «Hoy» entra por parámetro (una fecha fija de junio de
// 2026: ningún otro archivo de pruebas guarda alertas en esos días). Datos inventados.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contarPendientes, datosDeAlertas } from "@/app/alertas/datos";
import { marcarTodas, marcarVista } from "@/app/alertas/marcar";
import { limpiarEspecies } from "./apoyo/limpiar-especies";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const HOY = new Date("2026-06-15T00:00:00.000Z");
const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
let duenoId = "";
let familiaId = "";
let especieId = "";
const ids: Record<string, string> = {};

const movimiento = (d: string, cambios: Partial<Prisma.AlertaUncheckedCreateInput> = {}) =>
  db.alerta.create({
    data: {
      dia: dia(d), tipo: "MOVIMIENTO_DIA", instrumentoId: especieId, sentido: "BAJO", base: "CIERRE", precio: new Prisma.Decimal("90.5"), variacionPct: new Prisma.Decimal("-10"),
      umbral: new Prisma.Decimal("3"), traidoEn: new Date(`${d}T23:20:00.000Z`), fuente: "yahoo", esFechaEx: false, motorVersion: "alertas-v1", ...cambios,
    },
  });

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»: solo bases *_test`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-pant-alertas-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  familiaId = (await db.usuario.create({ data: { email: `familia-pant-alertas-${corrida}@ejemplo.invalid`, rol: "FAMILIA" } })).id;
  especieId = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `ZP${corrida}`, nombre: "Especie ficticia de la pantalla" } })).id;
  for (const [nombre, d] of [["hoy", "2026-06-15"], ["hace3", "2026-06-12"], ["borde7", "2026-06-09"], ["hace7", "2026-06-08"], ["borde30", "2026-05-17"], ["fuera", "2026-05-16"]] as const) {
    ids[nombre] = (await movimiento(d)).id;
  }
  // El futuro respecto de «hoy» tampoco entra.
  ids["manana"] = (await movimiento("2026-06-16")).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("datosDeAlertas", () => {
  it("trae los últimos 30 días (con sus bordes), agrupados por día, el más reciente primero, con el texto de la evidencia", async () => {
    const v = await datosDeAlertas(db, HOY);
    expect(v.dias.map((d) => d.dia)).toEqual(["2026-06-15", "2026-06-12", "2026-06-09", "2026-06-08", "2026-05-17"]);
    expect(v.total).toBe(5);
    expect(v.dias[0]!.titulo).toBe("15-jun-2026");
    const a = v.dias[0]!.alertas[0]!;
    expect(a.id).toBe(ids["hoy"]);
    expect(a.texto).toBe(`«ZP${corrida}»: cierre del día (90,5) está 10 % por debajo del cierre anterior.`);
    expect(a.procedencia).toEqual({ dia: "2026-06-15", traidoEn: "2026-06-15 18:20", fuente: "yahoo", tipo: "CIERRE" });
    expect(a.vista).toBeNull();
    expect(v.sinVer).toBe(5);
  });
});

describe("contarPendientes", () => {
  it("cuenta las de los últimos 7 días sin marcar (de hace 6 días a hoy)", async () => {
    expect(await contarPendientes(db, HOY)).toBe(3);
  });
});

describe("marcarVista y marcarTodas", () => {
  it("el dueño marca una: queda vista con su hora, el contador baja, y marcar otra vez no escribe nada", async () => {
    expect(await marcarVista(db, ids["hoy"]!, duenoId)).toEqual({ existe: true, marcadas: 1 });
    expect(await marcarVista(db, ids["hoy"]!, duenoId)).toEqual({ existe: true, marcadas: 0 });
    expect(await contarPendientes(db, HOY)).toBe(2);
    const v = await datosDeAlertas(db, HOY);
    expect(v.sinVer).toBe(4);
    expect(v.dias[0]!.alertas[0]!.vista).toMatch(/^\d{1,2}-[a-z]{3}-\d{4} \d{2}:\d{2}$/);
  });

  it("una alerta que no existe: existe falso, sin escribir", async () => {
    expect(await marcarVista(db, "no-existe", duenoId)).toEqual({ existe: false, marcadas: 0 });
  });

  it("la familia no marca: el disparador de la base lo rechaza", async () => {
    await expect(marcarVista(db, ids["hace3"]!, familiaId)).rejects.toThrow(/dueño/);
    await expect(marcarTodas(db, familiaId, HOY)).rejects.toThrow(/dueño/);
    expect(await db.alertaVista.count({ where: { alertaId: ids["hace3"]! } })).toBe(0);
  });

  it("«Marcar todas» marca las de la ventana de 30 días que faltan (ni las de fuera ni las del futuro) y repetirla marca 0", async () => {
    expect(await marcarTodas(db, duenoId, HOY)).toEqual({ marcadas: 4 });
    expect(await marcarTodas(db, duenoId, HOY)).toEqual({ marcadas: 0 });
    expect(await contarPendientes(db, HOY)).toBe(0);
    expect((await datosDeAlertas(db, HOY)).sinVer).toBe(0);
    expect(await db.alertaVista.count({ where: { alertaId: { in: [ids["fuera"]!, ids["manana"]!] } } })).toBe(0);
  });
});

// «Superada» (frente f): la alerta de dato viejo de la rueda queda superada si, después de detectarla (traidoEn > detectadaEn),
// llegó un dato de su especie más nuevo que el suyo (instante > instanteDato, o la apertura de las 9:30 si la fila no lo trae) y
// del día de la alerta. Se lee con un cliente de UNA conexión que hace SET ROLE pg_read_all_data (solo lee, como inv_app en estas
// tablas; la prueba con inv_app real es tests/unit/produccion/roles-base.test.ts, solo CI). Especies FICTICIA, 2027.
describe("datosDeAlertas · superada", () => {
  const DIA = "2027-04-12"; // lunes
  const HOY_2027 = dia(DIA);
  const cot = (hhmm: string, d = DIA): Date => new Date(`${d}T${hhmm}:00-05:00`);
  const especies: string[] = [];
  const idAlerta: Record<string, string> = {};
  let lector: PrismaClient;

  const especie = async (sufijo: string): Promise<string> => {
    const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICTICIAS${sufijo}${corrida}`, nombre: "Ficticia SA", activo: true } })).id;
    especies.push(id);
    return id;
  };
  const viejo = async (clave: string, instrumentoId: string, o: { instanteDato?: string | null; detectada?: string; sentido?: "RUEDA" | "CIERRE_FALTANTE" } = {}): Promise<void> => {
    const sentido = o.sentido ?? "RUEDA";
    idAlerta[clave] = (await db.alerta.create({
      data: {
        dia: dia(DIA), tipo: "DATO_VIEJO", instrumentoId, sentido, base: sentido === "RUEDA" ? "INTRADIA" : "CIERRE", motorVersion: "alertas-v2", detectadaEn: cot(o.detectada ?? "11:40"),
        ...(sentido === "RUEDA" ? { instanteDato: o.instanteDato === null ? null : cot(o.instanteDato ?? "10:00"), minutosDeEdad: 100, umbral: new Prisma.Decimal("62"), conRetraso: true, traidoEn: cot("10:20"), fuente: "yahoo" } : {}),
      },
    })).id;
  };
  const barra = (instrumentoId: string, instante: Date, traidoEn: Date) =>
    db.precioIntradia.create({ data: { instrumentoId, instante, precio: new Prisma.Decimal("1000"), fuente: "yahoo", conRetraso: true, traidoEn } });
  const meta = (instrumentoId: string, instante: Date, traidoEn: Date) =>
    db.precioNegocio.create({ data: { instrumentoId, instante, precio: new Prisma.Decimal("1000"), fuente: "yahoo:negocio", traidoEn } });
  const alertaDe = async (clave: string, db_: PrismaClient = lector) => (await datosDeAlertas(db_, HOY_2027)).dias.flatMap((d) => d.alertas).find((a) => a.id === idAlerta[clave]);
  const conteos = async () => ({
    alertas: await db.alerta.count({ where: { instrumentoId: { in: especies } } }),
    barras: await db.precioIntradia.count({ where: { instrumentoId: { in: especies } } }),
    metas: await db.precioNegocio.count({ where: { instrumentoId: { in: especies } } }),
    vistas: await db.alertaVista.count({ where: { alerta: { instrumentoId: { in: especies } } } }),
  });
  let antes: Awaited<ReturnType<typeof conteos>>;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    url.searchParams.set("connection_limit", "1");
    lector = new PrismaClient({ datasourceUrl: url.toString() });
    await lector.$executeRawUnsafe("SET ROLE pg_read_all_data");

    // A: dos datos posteriores; gana el primero que llegó (traído 12:03), no el de instante mayor.
    const a = await especie("A");
    await viejo("A", a);
    await barra(a, cot("11:30"), cot("12:05"));
    await barra(a, cot("11:45"), cot("12:03"));
    // B: ningún dato cuenta: traído antes de detectarla, instante no mayor al suyo, de ayer, del día siguiente o de otra especie.
    const b = await especie("B");
    await viejo("B", b);
    await barra(b, cot("11:55"), cot("11:30"));
    await barra(b, cot("09:50"), cot("12:00"));
    await barra(b, cot("10:00"), cot("12:00"));
    await barra(b, cot("15:55", "2027-04-09"), cot("12:00"));
    await barra(b, cot("10:00", "2027-04-13"), new Date(cot("12:00").getTime() + 86_400_000));
    // C: solo la meta (el negocio) trajo un dato posterior.
    const c = await especie("C");
    await viejo("C", c);
    await meta(c, cot("11:58"), cot("12:10"));
    // D: la falta de cierre no se supera aunque llegue un dato (f3).
    const d = await especie("D");
    await viejo("D", d, { sentido: "CIERRE_FALTANTE", detectada: "18:15" });
    await barra(d, cot("18:20"), cot("18:25"));
    // E y F: fila vieja sin hora de dato; cuenta desde la apertura (9:30).
    const e = await especie("E");
    await viejo("E", e, { instanteDato: null, detectada: "10:25" });
    await barra(e, cot("09:45"), cot("10:30"));
    const f = await especie("F");
    await viejo("F", f, { instanteDato: null, detectada: "10:25" });
    await barra(f, cot("09:20"), cot("10:30"));
    // G: sin ningún dato propio, mientras las demás especies sí tienen.
    await viejo("G", await especie("G"));
    antes = await conteos();
  });

  afterAll(async () => {
    await lector.$disconnect();
    await limpiarEspecies(db, { instrumentos: especies, cargas: [] });
  });

  it("el cliente corre como un rol que solo lee: no puede escribir en alerta ni en los precios", async () => {
    expect((await lector.$queryRaw<{ u: string }[]>`SELECT current_user::text AS u`)[0]?.u).toBe("pg_read_all_data");
    await expect(lector.$executeRaw`DELETE FROM alerta WHERE id = ${idAlerta["A"]!}`).rejects.toThrow(/permission denied|permiso denegado/i);
  });

  it("marca superada con el instante del PRIMER dato que llegó después de detectarla (barra o meta)", async () => {
    expect((await alertaDe("A"))?.superada).toBe("Superada: llegó un precio de las 11:45");
    expect((await alertaDe("C"))?.superada).toBe("Superada: llegó un precio de las 11:58");
  });

  it("no marca superada cuando el dato llegó antes, no es más nuevo, es de otro día o de otra especie", async () => {
    expect((await alertaDe("B"))?.superada).toBeNull();
    expect((await alertaDe("G"))?.superada).toBeNull();
  });

  it("la falta de cierre (f3) no se supera, aunque llegue un dato", async () => {
    expect((await alertaDe("D"))?.superada).toBeNull();
  });

  it("la fila vieja sin hora de dato cuenta desde la apertura: un dato de las 9:45 la supera, uno de las 9:20 no", async () => {
    expect((await alertaDe("E"))?.superada).toBe("Superada: llegó un precio de las 09:45");
    expect((await alertaDe("F"))?.superada).toBeNull();
  });

  it("todas las alertas dicen su hora de detección, en Colombia", async () => {
    expect((await alertaDe("A"))?.detectada).toBe("Detectada a las 11:40");
    expect((await alertaDe("D"))?.detectada).toBe("Detectada a las 18:15");
  });

  it("no escribe nada: los conteos de alertas, barras, metas y vistas quedan iguales y el total de la vista no cambia", async () => {
    const total = (await datosDeAlertas(lector, HOY_2027)).total;
    await datosDeAlertas(lector, HOY_2027);
    expect(await conteos()).toEqual(antes);
    expect((await datosDeAlertas(db, HOY_2027)).total).toBe(total);
  });

  it("el EXPLAIN es aceptable: con los recorridos secuenciales apagados, las barras y las metas se buscan por su índice (especie, instante)", async () => {
    const mod = (await import("@/app/alertas/datos")) as unknown as Record<string, unknown>;
    const construir = mod["consultaSuperadas"];
    expect(typeof construir).toBe("function");
    const consulta = (construir as (desde: Date, hoy: Date) => Prisma.Sql)(dia("2027-03-14"), HOY_2027);
    const plan = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL enable_seqscan = off");
      const filas = await tx.$queryRaw<{ "QUERY PLAN": unknown }[]>(Prisma.sql`EXPLAIN (FORMAT JSON) ${consulta}`);
      return JSON.stringify(filas[0]?.["QUERY PLAN"]);
    });
    expect(plan).toContain("precio_intradia");
    expect(plan).toContain("precio_negocio");
    expect(plan).not.toMatch(/"Node Type":"Seq Scan"[^}]*"Relation Name":"precio_(intradia|negocio)"/);
  });
});
