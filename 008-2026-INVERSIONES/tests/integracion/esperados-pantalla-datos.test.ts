// INV-SPEC-18 · F4 (ROJO) · lo que arma la pantalla de dividendos con los esperados: `datosEsperados(db, hoy)` de src/app/dividendos/datos.ts (NO existe aún) devuelve
// `{ tipo: "OK", filas, aviso, vacio }` con SOLO los esperados unidos a su decreto vigente (leerEsperadosUnidos), o `{ tipo: "ERROR", texto }` si la lectura falla, sin tumbar nada más.
// Contra la base de PRUEBAS, con la siembra por el camino real (tests/integracion/apoyo/esperados-pantalla-siembra.ts). La fila ajena de esta prueba (A con el decreto de B: la base la
// acepta) se COMPROMETE como dueño en una especie nueva de este archivo, porque `datosEsperados` recibe el cliente y abre sus propias lecturas (no cabe en el ROLLBACK de inv_app);
// el dueño inserta con una clave real y la base no la rechaza, como a inv_app. Los textos del aviso salen de las constantes `avisoDescartados` y `avisoPorRevisar` de
// `@/esperados/textos` (la F4 las crea): aquí no se escribe ninguna frase. Datos inventados (FICT*).
// Conteo del aviso: `datosEsperados` lee TODA la base, así que el N que debe decir el aviso lo mide esta prueba con leerEsperadosUnidos sobre todas las especies con decreto; en una base
// reiniciada (scripts/integracion.mjs) es 1 (la fila ajena) y así lo fija la primera prueba cuando N = 1. `datosDividendos` con y sin esperados lo cubre esperados-no-cambia-cifras: aquí solo
// se comprueba que correr `datosEsperados` no lo altera.
// Estado: ROJO por función ausente (datosEsperados) y módulo ausente (@/esperados/unidos). Solo bases *_test.
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { datosDividendos } from "@/app/dividendos/datos";
import { FILA, insertar, type Valor } from "./apoyo/esperados-filas";
import {
  BRUTO_AJENO, VALOR_AJENO, cargarDatosEsperados, cargarLeerUnidos, codigosDe, comoTexto, exigirBasePruebas, sembrarEscenario, textosDelAviso, type Escenario,
} from "./apoyo/esperados-pantalla-siembra";

const db = new PrismaClient();
let e: Escenario;
let claveAjena = "";
let idFilaAjena = "";

beforeAll(async () => {
  await exigirBasePruebas(db);
  e = await sembrarEscenario(db, "pantalla-datos");
  const fila: Record<string, Valor> = FILA({ instrumentoId: e.a.id, decretoId: e.decretoDeBId }, {
    cuota: 4, fechaAnuncio: e.fechasPasadas.anuncio, fechaDerecho: e.fechasPasadas.ex, fechaPago: e.fechasPasadas.pago, cantidad: 7,
    valorPorAccion: VALOR_AJENO, bruto: BRUTO_AJENO, brutoCop: "69.14", netoCop: "69.14",
  });
  claveAjena = String(fila["clave"]);
  idFilaAjena = String(fila["id"]);
  await db.$transaction((tx) => insertar(tx, fila));
}, 180_000);
afterAll(async () => {
  await db.$disconnect();
});

const espias = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
const consola = (): string => espias.flatMap((s) => s.mock.calls.map((c) => c.map(String).join(" "))).join("\n");
afterEach(() => espias.forEach((s) => s.mockClear()));
afterAll(() => espias.forEach((s) => s.mockRestore()));

const DATOS = (): string[] => [e.a.id, e.b.id, e.a.nemotecnico, e.b.nemotecnico, e.decretoDeBId, idFilaAjena, claveAjena, VALOR_AJENO, BRUTO_AJENO];
function sinNinguno(texto: string, datos: readonly string[], que: string): void {
  for (const dato of datos) expect(texto, `${que}: trae un dato que no debía`).not.toContain(dato);
}

/** Las especies con algún decreto: sobre ellas mide la prueba el N global (datosEsperados lee toda la base). */
async function todasLasEspecies(): Promise<string[]> {
  return (await db.dividendoDecretado.findMany({ distinct: ["instrumentoId"], select: { instrumentoId: true } })).map((d) => d.instrumentoId);
}

describe("la siembra de este archivo (controles, verde hoy)", () => {
  it("la fila ajena quedó vigente en la base: A cuota 4 con el decreto de B (la base la aceptó)", async () => {
    const filas = await db.$queryRawUnsafe<{ instrumentoId: string; decretoId: string; clave: string }[]>(
      `SELECT "instrumentoId", "decretoId", clave FROM movimiento_esperado WHERE id = '${idFilaAjena}' AND "reemplazadoEn" IS NULL`,
    );
    expect(filas).toEqual([{ instrumentoId: e.a.id, decretoId: e.decretoDeBId, clave: claveAjena }]);
  });
});

describe("datosEsperados: solo lo unido a su decreto vigente", () => {
  it("devuelve OK con las filas unidas; la fila ajena NO aparece (la lista tiene tantas filas como esperados unidos) y el aviso cuenta los descartados con el texto de la constante", async () => {
    const datosEsperados = await cargarDatosEsperados();
    const leerUnidos = await cargarLeerUnidos();
    const avisos = await textosDelAviso();
    const r = await datosEsperados(db, e.hoy);
    if (r.tipo !== "OK") throw new Error("datosEsperados devolvió ERROR con la base sana");

    const unidas = await leerUnidos(db, await todasLasEspecies(), e.hoy);
    const descartados = codigosDe(unidas);
    expect(descartados.filter((c) => c === "ESPECIE_DISTINTA"), "la fila ajena se descarta por especie").toHaveLength(1);
    expect(unidas.unidos.map((u) => u.esperado.clave)).not.toContain(claveAjena);
    expect(r.filas).toHaveLength(unidas.unidos.length);
    expect(r.vacio).toBe(false);
    expect(comoTexto(r.filas)).not.toContain(idFilaAjena);
    sinNinguno(comoTexto(r.filas), [claveAjena, idFilaAjena, e.decretoDeBId], "filas");
    // El aviso dice cuántos se descartaron con la frase de la constante (sin ids ni valores) y, si hay por revisar, también cuántos.
    expect(comoTexto(r.aviso)).toContain(avisos.descartados(unidas.descartados.length));
    if (unidas.porRevisar > 0) expect(comoTexto(r.aviso)).toContain(avisos.porRevisar(unidas.porRevisar));
    sinNinguno(comoTexto(r.aviso), DATOS(), "aviso");
  });

  it("en una base reiniciada solo se descarta la fila ajena: el aviso cuenta 1 (si otra prueba dejó filas obsoletas, N > 1 y esta prueba lo dice)", async () => {
    const leerUnidos = await cargarLeerUnidos();
    const datosEsperados = await cargarDatosEsperados();
    const avisos = await textosDelAviso();
    const unidas = await leerUnidos(db, await todasLasEspecies(), e.hoy);
    expect(unidas.descartados.length, "N global de descartados: si no es 1, hay filas obsoletas de otras pruebas en la base").toBeGreaterThanOrEqual(1);
    const r = await datosEsperados(db, e.hoy);
    if (r.tipo !== "OK") throw new Error("datosEsperados devolvió ERROR con la base sana");
    if (unidas.descartados.length === 1) expect(comoTexto(r.aviso)).toContain(avisos.descartados(1));
  });

  it("solo con esperados del escenario hay filas: `vacio` es false y cada fila viene sin ids ni claves", async () => {
    const datosEsperados = await cargarDatosEsperados();
    const r = await datosEsperados(db, e.hoy);
    if (r.tipo !== "OK") throw new Error("datosEsperados devolvió ERROR con la base sana");
    expect(r.filas.length).toBeGreaterThanOrEqual(4);
    const texto = comoTexto(r.filas);
    sinNinguno(texto, [e.a.id, e.b.id, e.decretoDeBId, claveAjena], "filas");
  });

  it("no deja nada en la consola cuando todo sale bien", async () => {
    const datosEsperados = await cargarDatosEsperados();
    await datosEsperados(db, e.hoy);
    sinNinguno(consola(), DATOS(), "consola");
  });

  it("no escribe nada: la tabla tiene las mismas filas antes y después", async () => {
    const datosEsperados = await cargarDatosEsperados();
    const contar = async (): Promise<number> => (await db.$queryRawUnsafe<{ n: number }[]>("SELECT count(*)::int AS n FROM movimiento_esperado"))[0]!.n;
    const antes = await contar();
    await datosEsperados(db, e.hoy);
    expect(await contar()).toBe(antes);
  });

  it("correr datosEsperados no altera lo que devuelve datosDividendos (guarda; la igualdad con y sin esperados es de esperados-no-cambia-cifras)", async () => {
    const datosEsperados = await cargarDatosEsperados();
    const antes = await datosDividendos(db, e.hoy, "1a");
    await datosEsperados(db, e.hoy);
    expect(await datosDividendos(db, e.hoy, "1a")).toEqual(antes);
  });
});

describe("si la lectura de los esperados falla: ERROR con un texto fijo, sin tumbar nada más, y solo el código en el log", () => {
  const SECRETO = (): string => `${e.a.id} ${e.a.nemotecnico} ${VALOR_AJENO} 12345,67`;
  /** Un cliente cuya lectura lanza un error con datos dentro: lo que una base caída o un fallo del driver pondría en el mensaje. */
  const dbQueFalla = (): unknown =>
    new Proxy({}, {
      get: () => {
        throw new Error(`falló con ${SECRETO()}`);
      },
    });

  it("devuelve { tipo: 'ERROR', texto } sin lanzar, y el texto no trae el mensaje del fallo ni ids ni montos", async () => {
    const datosEsperados = await cargarDatosEsperados();
    const r = await datosEsperados(dbQueFalla(), e.hoy);
    expect(r.tipo).toBe("ERROR");
    if (r.tipo !== "ERROR") return;
    expect(typeof r.texto).toBe("string");
    expect(r.texto.trim()).not.toBe("");
    sinNinguno(r.texto, [...DATOS(), "falló con", "12345,67"], "texto");
  });

  it("el log trae solo un código (en mayúsculas) y ningún id, nemotécnico ni monto; el mensaje del error no se imprime", async () => {
    const datosEsperados = await cargarDatosEsperados();
    await datosEsperados(dbQueFalla(), e.hoy);
    const salida = consola();
    expect(salida, "debe dejar el código del fallo en el log").toMatch(/\b[A-Z][A-Z0-9_]{2,}\b/);
    sinNinguno(salida, [...DATOS(), "falló con", "12345,67"], "log");
  });

  it("un fallo de esperados no tumba datosDividendos: la pantalla sigue pudiendo armar lo suyo con la misma base", async () => {
    const datosEsperados = await cargarDatosEsperados();
    const antes = await datosDividendos(db, e.hoy, "1a");
    await datosEsperados(dbQueFalla(), e.hoy);
    expect(await datosDividendos(db, e.hoy, "1a")).toEqual(antes);
  });
});
