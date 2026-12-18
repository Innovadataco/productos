// E3b (b) · B1 · el LECTOR AMPLIADO de la señal 8 contra la base de PRUEBAS (solo `inversiones_test`): arma las entradas del motor de UNA especie, se tenga o no, con la serie de E2' (Yahoo, vigente, COP, hasta hoy) y la
// ventana del motor (10 años). Prueba: 0 acciones; las filas que quedan fuera (otra fuente, reemplazada y posterior a hoy; el USD lo cubre la prueba UNITARIA de contrato: aquí la base ya lo rechaza y no se hace DDL en pruebas); el borde de los
// 10 años; la escisión con destino; los días no hábiles; dividendos, decretos y movimientos vacíos; y la PARIDAD con `leerEntradas` (las mismas curvas, byte a byte, con la semilla fija: el filtro COP es la única diferencia aceptada, D9).
// Datos FICTICIOS. Todo lo que se siembra se borra al final (lo que `precio_cierre` admite con `inv.reversion`, como limpiarEspecies). Fechas: cierres de 2018-2020 y de los bordes, y lo demás en diciembre de 2027 (como proyecciones.test.ts).
import { randomBytes } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exigirBaseDePruebas } from "./apoyo/base-de-pruebas";
import { limpiarEspecies } from "./apoyo/limpiar-especies";
import { enSoloLectura } from "@/conciliacion/leer";
import { escenariosEspecie, HORIZONTES_DECISION, type EscenariosEspecie } from "@/operar/decision/escenarios-especie";
import { PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import { leerEntradasDeEscenarios } from "@/operar/senales-servidor/leer-escenarios";
import { armarHistoria } from "@/proyecciones/historia";
import { leerEntradas } from "@/proyecciones/leer";
import { validarParametros } from "@/proyecciones/parametros";
import type { AccionEntrada, EntradasProyeccion } from "@/proyecciones/tipos";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toLowerCase().slice(-5);
const HOY = new Date("2027-12-31T00:00:00Z");
const DIA_MS = 86_400_000;
const dia = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date): string => d.toISOString().slice(0, 10);

/** Un id por especie de esta corrida (los nemotécnicos son únicos). */
const nemo = (n: string): string => `L8${n}${corrida}`.toUpperCase();
const ids: Record<string, string> = {};
const cargas: string[] = [];
let usuarioId = "";

/** 300 días de lunes a viernes desde 2019-04-01 (≥ 250: historia completa). */
const diasSerie: Date[] = [];
for (let d = dia("2019-04-01"); diasSerie.length < 300; d = new Date(d.getTime() + DIA_MS)) if (d.getUTCDay() % 6 !== 0) diasSerie.push(d);
const precioDe = (j: number): string => (1237.41 + 0.37 * j + 5.3 * Math.sin(j)).toFixed(2);

const cierre = (instrumentoId: string, fecha: Date, precio: string, extra: Partial<Prisma.PrecioCierreCreateManyInput> = {}): Prisma.PrecioCierreCreateManyInput =>
  ({ instrumentoId, fecha, precio: new Prisma.Decimal(precio), fuente: "yahoo", estado: "NO_VERIFICADO", ...extra });
const especie = (n: string, nombre: string) => db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: nemo(n), nombre } }).then((i) => { ids[n] = i.id; return i.id; });

/** Lo que usa la producción: el lector DENTRO de la foto de solo lectura (REPEATABLE READ, READ ONLY). */
const leer = (n: string, cantidad = 0n) =>
  enSoloLectura(db, (tx) => leerEntradasDeEscenarios(tx, HOY, { instrumentoId: ids[n]!, nemotecnico: nemo(n), cantidad }));
const accionDe = (e: EntradasProyeccion): AccionEntrada => {
  const p = e.posiciones[0];
  if (p === undefined || p.tipo !== "ACCION") throw new Error("se esperaba una acción");
  return p;
};
const tablaDeCierres = (a: AccionEntrada): string[][] => a.cierres.map((c) => [iso(c.dia), String(c.precio)]);
const parametros = () => {
  const v = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: 300, semilla: 46133 });
  if (!v.ok) throw new Error("parámetros inválidos");
  return v.valor;
};
const bytes = (r: Extract<EscenariosEspecie, { estado: "OK" }>): string =>
  HORIZONTES_DECISION.map((m) => Buffer.from(r.precios.get(m)!.buffer, r.precios.get(m)!.byteOffset, r.precios.get(m)!.byteLength).toString("hex")).join("|");
const ok = (r: EscenariosEspecie): Extract<EscenariosEspecie, { estado: "OK" }> => {
  if (r.estado !== "OK") throw new Error(`se esperaba OK y llegó ${r.estado}`);
  return r;
};

beforeAll(async () => {
  await exigirBaseDePruebas(db);
  usuarioId = (await db.usuario.create({ data: { email: `dueno-l8-${corrida}@ejemplo.invalid`, rol: "DUENO" } })).id;
  const carga = async (tipoFuente: "TRII_ORDENES" | "TRII_DIVIDENDOS") => {
    const c = await db.cargaArchivo.create({ data: { tipoFuente, nombreArchivo: `l8-${corrida}.ficticio.csv`, sha256: randomBytes(32).toString("hex"), estado: "CARGADO", cargadoPorId: usuarioId } });
    cargas.push(c.id);
    return c.id;
  };
  for (const [n, nombre] of [["sin", "Sin acciones ficticia"], ["con", "Con acciones ficticia"], ["borde", "Borde de 10 años ficticia"], ["usd", "Con fila en dólares ficticia"],
    ["org", "Origen ficticio"], ["dst", "Destino ficticio"], ["cad", "Destino de cadena ficticio"], ["pre", "Origen previo ficticio"]] as const) await especie(n, nombre);

  // «sin»: la serie completa y, a su lado, lo que NO debe leerse: otra fuente, una reemplazada y una posterior a hoy.
  await db.precioCierre.createMany({
    data: [
      ...diasSerie.map((f, j) => cierre(ids["sin"]!, f, precioDe(j))),
      cierre(ids["sin"]!, diasSerie[1]!, "9999.13", { fuente: "otra" }),
      cierre(ids["sin"]!, diasSerie[2]!, "9998.17", { reemplazadoEn: new Date() }),
      cierre(ids["sin"]!, dia("2028-01-03"), "9997.19"),
    ],
  });
  // «con»: la misma serie y una posición viva (orden y lote), con un dividendo pagado: lo que `leerEntradas` trae y el lector ampliado no.
  await db.precioCierre.createMany({ data: diasSerie.map((f, j) => cierre(ids["con"]!, f, precioDe(j + 3))) });
  const cargaOrdenes = await carga("TRII_ORDENES");
  const filaOrden = await db.filaFuente.create({ data: { tipoFuente: "TRII_ORDENES", claveNatural: `l8-${corrida}-orden`, ocurrencia: 1, primeraCargaId: cargaOrdenes, primeraFilaNo: 1, crudo: { ficticio: true } } });
  const compra = dia("2027-12-06");
  const orden = await db.orden.create({
    data: {
      filaFuenteId: filaOrden.id, puestaEn: compra, fechaOperacion: compra, fechaLiquidacion: dia("2027-12-08"), instrumentoId: ids["con"]!, lado: "COMPRA", estado: "APROBADO",
      cantidadCompletada: 37n, precioUnitario: new Prisma.Decimal(100), totalInvertido: new Prisma.Decimal(3700), comision: new Prisma.Decimal(0), totalEstimado: new Prisma.Decimal(3700),
    },
  });
  await db.lote.create({
    data: { instrumentoId: ids["con"]!, origen: "COMPRA", ordenId: orden.id, fuenteCosto: "TRII_ORDEN", fechaCompra: compra, fechaLiquidacion: dia("2027-12-08"), cantidad: 37n, costoUnitario: new Prisma.Decimal(100), costoTotal: new Prisma.Decimal(3700) },
  });
  const cargaDividendos = await carga("TRII_DIVIDENDOS");
  const filaDividendo = await db.filaFuente.create({ data: { tipoFuente: "TRII_DIVIDENDOS", claveNatural: `l8-${corrida}-dividendo`, ocurrencia: 1, primeraCargaId: cargaDividendos, primeraFilaNo: 1, crudo: { ficticio: true } } });
  await db.dividendo.create({ data: { filaFuenteId: filaDividendo.id, fechaPago: dia("2027-12-20"), instrumentoId: ids["con"]!, montoNeto: new Prisma.Decimal("47.93") } });

  // «borde»: el día de hoy−10 años (2017-12-31) entra y el anterior no; 2018-12-30 entra (una ventana de 9 años lo perdería); hoy entra y el día siguiente no.
  await db.precioCierre.createMany({
    data: [
      cierre(ids["borde"]!, dia("2016-12-31"), "811.10"), // 11 años: fuera
      cierre(ids["borde"]!, dia("2017-12-30"), "812.20"), // un día antes del borde: fuera
      cierre(ids["borde"]!, dia("2017-12-31"), "813.30"), // el borde: dentro
      cierre(ids["borde"]!, dia("2018-12-30"), "814.40"), // 9 años y un día: dentro
      cierre(ids["borde"]!, HOY, "815.50"),
      cierre(ids["borde"]!, dia("2028-01-01"), "816.60"), // el día después de hoy: fuera
    ],
  });
  // «usd»: dos cierres en pesos; la fila en dólares no se puede sembrar (la base la rechaza).
  await db.precioCierre.createMany({ data: [cierre(ids["usd"]!, dia("2019-05-02"), "700.10"), cierre(ids["usd"]!, dia("2019-05-03"), "701.20")] });
  // Escisiones: org→dst y dst→cad (hasta hoy), pre→org (org como DESTINO), y org→cad después de hoy (no entra). Los cierres de cad y de pre no se leen.
  await db.eventoCorporativo.createMany({
    data: [
      { tipo: "ESCISION", fecha: dia("2027-12-10"), origenId: ids["org"]!, destinoId: ids["dst"]!, razon: new Prisma.Decimal("0.37") },
      { tipo: "ESCISION", fecha: dia("2027-12-20"), origenId: ids["dst"]!, destinoId: ids["cad"]! },
      { tipo: "ESCISION", fecha: dia("2027-12-05"), origenId: ids["pre"]!, destinoId: ids["org"]! },
      { tipo: "ESCISION", fecha: dia("2028-02-01"), origenId: ids["org"]!, destinoId: ids["cad"]! },
    ],
  });
  await db.precioCierre.createMany({
    data: [
      cierre(ids["org"]!, dia("2019-06-03"), "400.10"), cierre(ids["org"]!, dia("2019-06-04"), "401.20"),
      cierre(ids["dst"]!, dia("2019-06-03"), "500.10"), cierre(ids["dst"]!, dia("2019-06-04"), "501.20"), cierre(ids["dst"]!, dia("2028-01-04"), "502.30"),
      cierre(ids["cad"]!, dia("2019-06-03"), "600.10"),
      cierre(ids["pre"]!, dia("2019-06-03"), "300.10"),
    ],
  });
}, 60_000);

afterAll(async () => {
  try {
    const lista = Object.values(ids).map((i) => `'${i}'`).join(", ");
    if (lista !== "") {
      await exigirBaseDePruebas(db);
      await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
        await tx.$executeRawUnsafe(`DELETE FROM dividendo WHERE "instrumentoId" IN (${lista})`);
        await tx.$executeRawUnsafe(`DELETE FROM evento_corporativo WHERE "origenId" IN (${lista}) OR "destinoId" IN (${lista})`);
      });
      await limpiarEspecies(db, { instrumentos: Object.values(ids), cargas });
    }
    if (usuarioId !== "") await db.$executeRawUnsafe(`DELETE FROM usuario WHERE id = '${usuarioId}'`);
  } finally {
    await db.$disconnect();
  }
}, 60_000);

describe("lector ampliado de la señal 8 · una especie que NO se tiene (0 acciones)", () => {
  it("la acción entra con cantidad 0 y TODOS sus cierres de Yahoo en COP, ascendentes: 300 filas, ni una de las que no cuentan", async () => {
    const a = accionDe(await leer("sin"));
    expect(a).toMatchObject({ tipo: "ACCION", instrumentoId: ids["sin"], nombre: nemo("sin"), cantidad: 0 });
    expect(tablaDeCierres(a)).toEqual(diasSerie.map((f, j) => [iso(f), String(Number(precioDe(j)))]));
  });

  it("otra fuente, reemplazada y posterior a hoy quedan FUERA (ningún precio sentinela 9997-9999 en la serie)", async () => {
    const a = accionDe(await leer("sin"));
    expect(a.cierres).toHaveLength(300);
    expect(a.cierres.filter((c) => c.precio > 9000)).toEqual([]);
    expect(Math.max(...a.cierres.map((c) => c.dia.getTime()))).toBeLessThanOrEqual(HOY.getTime());
  });

  it("con historia completa el motor da cifras (OK) y su valor de hoy es 0, no null: la acción NO queda «sin cierres»", async () => {
    const e = await leer("sin");
    const posicion = armarHistoria(e).posiciones[0]!;
    expect(posicion.valorHoy).toBe(0);
    expect(posicion.estado).toBe("PROYECTADA");
    const a = accionDe(e);
    const r = ok(escenariosEspecie({ historia: e, accion: a, referencia: a.cierres.at(-1)!.precio, parametros: parametros() }));
    expect([...r.abanicos.keys()]).toEqual([1, 3, 6, 12]);
    for (const m of HORIZONTES_DECISION) expect(r.abanicos.get(m)!.p5).toBeLessThan(r.abanicos.get(m)!.p95);
  });

  it("el camino de hoy NO la ve: `leerEntradas` solo trae las especies que se tienen (por eso el simulador decía «sin dato»)", async () => {
    const hoy = await leerEntradas(db, HOY);
    expect(hoy.posiciones.some((p) => p.instrumentoId === ids["sin"])).toBe(false);
    expect(hoy.posiciones.some((p) => p.instrumentoId === ids["con"])).toBe(true);
  });

  it("una especie sin ningún cierre: la acción entra con cierres vacíos y el motor dice SIN_CIERRES (no lanza)", async () => {
    const vacia = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: nemo("vacia"), nombre: "Sin cierres ficticia" } });
    ids["vacia"] = vacia.id;
    const e = await leer("vacia");
    const a = accionDe(e);
    expect(a.cierres).toEqual([]);
    expect(escenariosEspecie({ historia: e, accion: a, referencia: 1, parametros: parametros() }).estado).toBe("SIN_CIERRES");
  });
});

describe("lector ampliado de la señal 8 · la serie de E2' (Yahoo, vigente, COP, hasta hoy)", () => {
  it("la base rechaza hoy una fila en USD (23514, precio_cierre_moneda_cop_chk): el filtro COP del lector es un cinturón cubierto solo en la prueba unitaria de contrato (sin DDL en integración, orden de Fábrica Inv)", async () => {
    await expect(db.precioCierre.create({ data: { instrumentoId: ids["usd"]!, fecha: dia("2019-05-07"), precio: new Prisma.Decimal("1.5"), fuente: "yahoo", estado: "NO_VERIFICADO", moneda: "USD" } })).rejects.toThrow(/precio_cierre_moneda_cop_chk|23514/);
  });

  it("el borde de los 10 años: hoy−10 años (2017-12-31) entra y el día anterior no; 2018-12-30 entra (no es ventana de 9) y 2016-12-31 no (no es de 11); hoy entra y el día siguiente no", async () => {
    const a = accionDe(await leer("borde"));
    expect(tablaDeCierres(a)).toEqual([["2017-12-31", "813.3"], ["2018-12-30", "814.4"], ["2027-12-31", "815.5"]]);
  });
});

describe("lector ampliado de la señal 8 · escisiones y calendario", () => {
  it("escisión con destino: las propias (como origen y como destino), la del destino (cadena) y NO la posterior a hoy; los cierres solo del destino", async () => {
    const e = await leer("org");
    const nombre = (id: string) => Object.entries(ids).find(([, v]) => v === id)![0];
    expect(e.escisiones.map((x) => [nombre(x.origenId), nombre(x.destinoId), iso(x.fecha), x.razon])).toEqual([
      ["pre", "org", "2027-12-05", null],
      ["org", "dst", "2027-12-10", 0.37],
      ["dst", "cad", "2027-12-20", null],
    ]);
    expect(Object.keys(e.cierresDestino)).toEqual([ids["dst"]]);
    expect(e.cierresDestino[ids["dst"]!]!.map((c) => [iso(c.dia), c.precio])).toEqual([["2019-06-03", 500.1], ["2019-06-04", 501.2]]); // el de 2028 es posterior a hoy
    expect(tablaDeCierres(accionDe(e))).toEqual([["2019-06-03", "400.1"], ["2019-06-04", "401.2"]]);
  });

  it("los días no hábiles son los de calendario_bvc, tal cual", async () => {
    const e = await leer("sin");
    const enBase = await db.calendarioBvc.findMany({ where: { esHabil: false }, select: { dia: true } });
    expect(e.noHabiles.length).toBeGreaterThan(0);
    expect(e.noHabiles.map(iso).sort()).toEqual(enBase.map((d) => iso(d.dia)).sort());
  });
});

describe("lector ampliado de la señal 8 · dividendos, decretos y movimientos VACÍOS", () => {
  it("una especie con acciones, con un dividendo pagado y una orden: `leerEntradas` los trae y el lector ampliado NO", async () => {
    const delPortafolio = await leerEntradas(db, HOY);
    const hoy = delPortafolio.posiciones.find((p): p is AccionEntrada => p.tipo === "ACCION" && p.instrumentoId === ids["con"]);
    if (hoy === undefined) throw new Error("la especie viva no salió de leerEntradas");
    expect(hoy.cantidad).toBe(37);
    expect(hoy.dividendos).toHaveLength(1);
    expect(hoy.movimientos.length).toBeGreaterThan(0);
    const a = accionDe(await leer("con", 37n));
    expect(a.cantidad).toBe(37);
    expect(a.dividendos).toEqual([]);
    expect(a.decretos).toEqual([]);
    expect(a.movimientos).toEqual([]);
  });
});

describe("lector ampliado de la señal 8 · PARIDAD con `leerEntradas` (D9: el filtro COP es la única diferencia aceptada)", () => {
  async function ambos() {
    const delPortafolio = await leerEntradas(db, HOY);
    const propia = delPortafolio.posiciones.find((p): p is AccionEntrada => p.tipo === "ACCION" && p.instrumentoId === ids["con"]);
    if (propia === undefined) throw new Error("la especie viva no salió de leerEntradas");
    const ampliada = await leer("con", 37n);
    return { delPortafolio, propia, ampliada, accionAmpliada: accionDe(ampliada) };
  }
  const correr = (historia: EntradasProyeccion, accion: AccionEntrada): Extract<EscenariosEspecie, { estado: "OK" }> =>
    ok(escenariosEspecie({ historia, accion, referencia: accion.cierres.at(-1)!.precio, parametros: parametros() }));

  it("los cierres de la especie son los mismos, uno a uno (todo en COP)", async () => {
    const { propia, accionAmpliada } = await ambos();
    expect(propia.cierres).toHaveLength(300);
    expect(accionAmpliada.cierres).toEqual(propia.cierres);
  });

  it("`escenariosEspecie` con el lector ampliado y con `leerEntradas` da los MISMOS precios de las 300 trayectorias en los 4 plazos, byte a byte, y los mismos abanicos (semilla fija)", async () => {
    const { delPortafolio, propia, ampliada, accionAmpliada } = await ambos();
    const viejo = correr(delPortafolio, propia);
    const nuevo = correr(ampliada, accionAmpliada);
    expect(bytes(nuevo)).toBe(bytes(viejo));
    expect([...nuevo.abanicos]).toEqual([...viejo.abanicos]);
    expect(nuevo.referencia).toBe(viejo.referencia);
    expect(nuevo.precios.get(12)!.length).toBe(300);
  });

  it("CONTROL POSITIVO · la comparación distingue: sin el primer cierre de la serie, o con otra semilla, los precios cambian", async () => {
    const { ampliada, accionAmpliada } = await ambos();
    const base = bytes(correr(ampliada, accionAmpliada));
    expect(bytes(correr(ampliada, { ...accionAmpliada, cierres: accionAmpliada.cierres.slice(1).map((c, j) => (j === 0 ? { ...c, precio: c.precio * 1.5 } : c)) }))).not.toBe(base);
    const otraSemilla = ok(escenariosEspecie({ historia: ampliada, accion: accionAmpliada, referencia: accionAmpliada.cierres.at(-1)!.precio, parametros: { ...parametros(), semilla: 7 } }));
    expect(bytes(otraSemilla)).not.toBe(base);
  });

  it("la cantidad no mueve el precio: la misma especie con 0 acciones da los mismos precios que con 37", async () => {
    const con = await leer("con", 37n);
    const sin = await leer("con", 0n);
    expect(bytes(correr(sin, accionDe(sin)))).toBe(bytes(correr(con, accionDe(con))));
  });
});
