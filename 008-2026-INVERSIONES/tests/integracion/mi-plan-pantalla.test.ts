// «Mi plan» (R4) · lo que lee la pantalla contra la base de PRUEBAS: la propuesta sale de la versión vigente y LEER NO ESCRIBE.
//  - la propuesta: las reglas que dejó el importador («No tocar») salen como propuesta, las de «Mi plan» como guardadas, y una
//    especie sin reglas, libre; los generales; la última versión (contra ella se guarda) y la programada, si la hay;
//  - leer dos veces no cambia ni una fila de plan_version ni de regla_plan (ni las decisiones) y da lo mismo.
// Datos inventados. Las versiones que crea se borran al final (limpiar-plan.ts) para no mover la cadena del plan.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { datosMiPlan } from "@/app/mi-plan/datos";
import { sumarDias } from "@/plan/fechas";
import { crearVersionPlan } from "@/plan/versiones";
import { limpiarPlan } from "./apoyo/limpiar-plan";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-6);
let base = new Date("2023-05-22T00:00:00.000Z");
let duenoId = "";
let instA = "";
let instB = "";
let instC = "";
const creadas: string[] = [];
const mas = (d: number) => sumarDias(base, d);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const conteos = async () => [await db.planVersion.count(), await db.reglaPlan.count(), await db.decision.count()];

beforeAll(async () => {
  const nombre = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombre.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombre}»: solo bases *_test`);
  duenoId = (await db.usuario.create({ data: { email: `dueno-mi-plan-pantalla-${corrida.toLowerCase()}@ejemplo.invalid`, rol: "DUENO" } })).id;
  instA = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `MPPA${corrida}`, nombre: "Acción ficticia A" } })).id;
  instB = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `MPPB${corrida}`, nombre: "Acción ficticia B" } })).id;
  instC = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `MPPC${corrida}`, nombre: "Acción ficticia C" } })).id;
  const ultima = await db.planVersion.findFirst({ orderBy: { version: "desc" } });
  if (ultima && ultima.vigenteDesde >= base) base = sumarDias(ultima.vigenteDesde, 1);
  const v = await crearVersionPlan(
    db,
    {
      vigenteDesde: mas(0),
      motivo: "Plan ficticio de la pantalla de Mi plan",
      autorId: duenoId,
      reglas: [
        { instrumentoId: instA, condicion: "NINGUNA", nivel: null, accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, detalle: "No tocar — ficticio" },
        { instrumentoId: instB, condicion: "NINGUNA", nivel: null, accion: "NO_VENDER", cantidad: null, plazoHasta: mas(30), detalle: "Mi plan: no vender." },
        { instrumentoId: null, condicion: "MONTO_ORDEN_BAJO", nivel: "100000", accion: "NO_ACTUAR", cantidad: null, plazoHasta: null, detalle: "Mínimo por orden: $ 100.000" },
      ],
    },
    { hoy: mas(0) },
  );
  creadas.push(v.id);
});

afterAll(async () => {
  await limpiarPlan(db, creadas);
  await db.$disconnect();
});

describe("datosMiPlan", () => {
  it("la propuesta sale del plan vigente: importada = PROPUESTA, de Mi plan = GUARDADA, sin reglas = libre", async () => {
    const d = await datosMiPlan(db, mas(5));
    const por = (id: string) => d.especies.find((e) => e.id === id)!;
    expect(d.estado).toBe("LISTO");
    expect(d.programada).toBeNull();
    expect(d.vigente?.desde).toBe(iso(mas(0)));
    expect(por(instA)).toMatchObject({ nemotecnico: `MPPA${corrida}`, origen: "PROPUESTA", conReglas: true, fila: { comprar: "NO", vender: "NO", nota: "ficticio" } });
    expect(por(instB)).toMatchObject({ origen: "GUARDADA", conReglas: true, fila: { comprar: "SI", vender: "NO", hasta: iso(mas(30)) } });
    expect(por(instC)).toMatchObject({ origen: "GUARDADA", conReglas: false, fila: { comprar: "SI", vender: "SI", nota: "" } });
    expect(d.generales).toEqual({ minimo: "100.000", excepciones: [], sinTopeDePeso: false });
    expect(d.versionBase).toBe((await db.planVersion.findFirstOrThrow({ orderBy: { version: "desc" } })).version);
  });

  it("leer no escribe: dos lecturas dan lo mismo y no cambian ninguna fila del plan ni de las decisiones", async () => {
    const antes = await conteos();
    const una = await datosMiPlan(db, mas(5));
    const otra = await datosMiPlan(db, mas(5));
    expect(otra).toEqual(una);
    expect(await conteos()).toEqual(antes);
  });

  it("una versión programada se dice y la propuesta sigue siendo la de la vigente", async () => {
    const ultima = await db.planVersion.findFirstOrThrow({ orderBy: { version: "desc" } });
    const programada = await crearVersionPlan(db, { vigenteDesde: mas(50), motivo: "Programada ficticia", autorId: duenoId, reglas: [{ instrumentoId: instC, condicion: "NINGUNA", nivel: null, accion: "NO_COMPRAR", cantidad: null, plazoHasta: null, detalle: "Mi plan: no comprar." }] }, { hoy: mas(6), ultimaEsperada: ultima.version });
    creadas.push(programada.id);
    const antes = await conteos();
    const d = await datosMiPlan(db, mas(7));
    expect(d.programada).toEqual({ numero: programada.version, desde: iso(mas(50)) });
    expect(d.versionBase).toBe(programada.version);
    expect(d.especies.find((e) => e.id === instC)!.fila.comprar).toBe("SI");
    expect(await conteos()).toEqual(antes);
  });
});
