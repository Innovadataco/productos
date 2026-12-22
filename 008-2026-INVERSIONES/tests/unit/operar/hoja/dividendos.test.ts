// El plegable «Dividendos de la empresa» de la hoja de vida (HOJA-DP): arriba los próximos decretos y los pagos pendientes, debajo lo
// pagado por año. Puro. La prueba de IGUALDAD ata cada cifra a la del panel de /dividendos (D2) para esa especie. Datos inventados.
import { describe, expect, it } from "vitest";
import { aVistaDividendos } from "@/app/dividendos/serializar";
import { controlar, eventosVigentes } from "@/dividendos/controles";
import { pagadoNeto } from "@/dividendos/pagado";
import { proyectar } from "@/dividendos/proyeccion";
import { rentabilidades } from "@/dividendos/rentabilidad";
import type { DecretoEntrada, PagoCobrado } from "@/dividendos/tipos";
import { armarDividendos } from "@/operar/hoja/dividendos";
import type { DecretoHoja, FuenteDecreto, Seccion } from "@/operar/hoja/tipos";
import { accion, entradas } from "../../proyecciones/ficticio";
import { RECHAZADAS } from "../../datos-oficiales/decretos/dominio-emisor.casos";
import { D, decretoHoja, dividendo, dia, especieViva, filaYahoo, proximo, proximoUsd } from "./ficticio";

function ok<T>(s: Seccion<T>): T {
  if (s.tipo !== "OK") throw new Error(`se esperaba OK y llegó ${JSON.stringify(s)}`);
  return s.valor;
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const A = "id-fict-a";
const B = "id-fict-b";
/** La especie A con 100 acciones desde enero (la tenencia que usan los controles). */
const conAcciones = (extra: Parameters<typeof especieViva>[0] = {}) =>
  especieViva({ entradas: entradas([accion(A, 60, [], { movimientos: [{ fecha: dia("2027-01-04"), cantidad: 100n }] })]), ...extra });

describe("armarDividendos · los próximos decretos", () => {
  it("lista fecha ex, fecha de pago, valor y fuente de cada decreto con ex desde hoy", () => {
    const d = conAcciones({ proximos: [proximo({ referenciaOficial: "sfc:FICT-1" })], decretos: [decretoHoja({ referenciaOficial: "sfc:FICT-1" })] });
    const [p] = ok(armarDividendos(d)).proximos;
    if (p?.moneda !== "COP") throw new Error("debía ser en pesos");
    expect([p!.clase, p!.valorPorAccion.toString(), iso(p!.fechaEx), iso(p!.fechaPago), p!.fuente, p!.brutoEstimado!.toString()]).toEqual(["PROXIMO", "25", "2027-07-08", "2027-07-20", "SFC", "1500"]);
  });

  it("no inventa un «estado»: la base no tiene ninguno (un decreto que cuenta es oficial por definición y no se rotula)", () => {
    const d = conAcciones({ proximos: [proximo()], decretos: [decretoHoja()] });
    expect(Object.keys(ok(armarDividendos(d)).proximos[0]!)).not.toContain("estado");
  });

  it("cada decreto trae la NOTA que se cargó en D1 (la de su propio decreto, por id), recortada", () => {
    const d = conAcciones({
      proximos: [proximo({ id: "dec-1" }), proximo({ id: "dec-2", cuota: 2, fechaEx: dia("2027-09-01"), fechaPago: dia("2027-09-15") })],
      decretos: [decretoHoja({ id: "dec-1", nota: "  Pago en dos cuotas, según aviso ficticio.  " }), decretoHoja({ id: "dec-2", cuota: 2, nota: "Segunda cuota ficticia." })],
    });
    expect(ok(armarDividendos(d)).proximos.map((p) => [p.id, p.nota])).toEqual([["dec-1", "Pago en dos cuotas, según aviso ficticio."], ["dec-2", "Segunda cuota ficticia."]]);
  });

  it("sin nota (nula, vacía o solo espacios), o sin decreto que la traiga: null, y no se pinta nada en su lugar", () => {
    const sinNota = (nota: string | null) => ok(armarDividendos(conAcciones({ proximos: [proximo()], decretos: [decretoHoja({ nota })] }))).proximos[0]!.nota;
    expect([sinNota(null), sinNota(""), sinNota("   \n ")]).toEqual([null, null, null]);
    expect(ok(armarDividendos(conAcciones({ proximos: [proximo()], decretos: [] }))).proximos[0]!.nota).toBeNull();
  });

  it("la nota de un decreto de otra especie o de otro id no se le pega a este", () => {
    const d = conAcciones({ proximos: [proximo({ id: "dec-1" })], decretos: [decretoHoja({ id: "dec-1", nota: null }), decretoHoja({ id: "dec-9", nota: "De otro." }), decretoHoja({ id: "dec-1", instrumentoId: B, nota: "De la otra especie." })] });
    expect(ok(armarDividendos(d)).proximos[0]!.nota).toBeNull();
  });

  it("una nota con marcas o con comillas llega como texto, sin tocarse (el escape es de la pantalla)", () => {
    const nota = `<b>"ficticia"</b> & 'otra'`;
    expect(ok(armarDividendos(conAcciones({ proximos: [proximo()], decretos: [decretoHoja({ nota })] }))).proximos[0]!.nota).toBe(nota);
  });

  it("la fuente sale de la referencia oficial: el radicado y la SFC son SFC; la BVC, BVC", () => {
    const fuente = (referenciaOficial: string) => ok(armarDividendos(conAcciones({ proximos: [proximo({ referenciaOficial })] }))).proximos[0]!.fuente;
    expect(fuente("sfc:FICT-9")).toBe("SFC");
    expect(fuente("https://www.superfinanciera.gov.co/publicaciones/ficticio")).toBe("SFC");
    expect(fuente("https://www.bvc.com.co/ficticio/aviso")).toBe("BVC");
  });

  it("el enlace de la referencia solo se ofrece si es https de la SFC o la BVC (o del emisor de la especie): lo demás, texto", () => {
    const ref = (referenciaOficial: string) => ok(armarDividendos(conAcciones({ proximos: [proximo({ referenciaOficial })] }))).proximos[0]!.referencia;
    expect(ref("https://www.bvc.com.co/ficticio/aviso")).toEqual({ tipo: "ENLACE", href: "https://www.bvc.com.co/ficticio/aviso", fuente: "BVC" });
    expect(ref("https://www.superfinanciera.gov.co/ficticio/aviso")).toEqual({ tipo: "ENLACE", href: "https://www.superfinanciera.gov.co/ficticio/aviso", fuente: "SFC" });
    expect(ref("sfc:FICT-9")).toEqual({ tipo: "RADICADO", radicado: "FICT-9" });
    expect(ref("javascript:alert(1)")).toEqual({ tipo: "TEXTO", texto: "javascript:alert(1)" });
    // Sin dominio guardado en la especie (la de ficticio.ts no lo tiene): el https de un emisor no es enlace.
    expect(ref("https://emisor-ficticio.test/ir/aviso")).toEqual({ tipo: "TEXTO", texto: "https://emisor-ficticio.test/ir/aviso" });
  });
});

// INV-SPEC-17 / D-042 · la página del emisor de la especie en la hoja: fuente EMISOR (nunca «SFC»), con el dominio de SU especie.
describe("armarDividendos · la referencia del emisor de la especie (D-042)", () => {
  const DOMINIO = "emisor-ficticio.test";
  const conDominio = (dominioEmisor: string | null, extra: Parameters<typeof especieViva>[0] = {}) => conAcciones({ instrumento: { ...especieViva().instrumento, dominioEmisor }, ...extra });
  const primero = (d: ReturnType<typeof conAcciones>) => ok(armarDividendos(d)).proximos[0]!;

  it("un host del emisor (el dominio o un subdominio) es enlace y su fuente es EMISOR, NO «SFC»", () => {
    for (const host of ["emisor-ficticio.test", "ir.emisor-ficticio.test"]) {
      const p = primero(conDominio(DOMINIO, { proximos: [proximo({ referenciaOficial: `https://${host}/ir/aviso` })] }));
      expect(p.fuente, host).toBe("EMISOR");
      expect(p.fuente, host).not.toBe("SFC");
      expect(p.referencia, host).toEqual({ tipo: "ENLACE", href: `https://${host}/ir/aviso`, fuente: "EMISOR" });
    }
  });

  it("también en un decreto en USD (la hoja los pinta aparte): fuente EMISOR", () => {
    const p = primero(conDominio(DOMINIO, { proximosUsd: [proximoUsd({ referenciaOficial: "https://ir.emisor-ficticio.test/usd" })] }));
    expect(p.fuente).toBe("EMISOR");
    expect(p.referencia).toMatchObject({ tipo: "ENLACE", fuente: "EMISOR" });
  });

  it("la SFC y la BVC conservan su rótulo aunque la especie tenga dominio guardado", () => {
    const fuente = (referenciaOficial: string) => primero(conDominio(DOMINIO, { proximos: [proximo({ referenciaOficial })] })).fuente;
    expect(fuente("https://www.superfinanciera.gov.co/x")).toBe("SFC");
    expect(fuente("https://www.bvc.com.co/x")).toBe("BVC");
    expect(fuente("sfc:FICT-1")).toBe("SFC");
  });

  it.each(RECHAZADAS.map((c) => [c.caso, c.referencia] as const))("con el dominio de la especie, NO es enlace y no tiene fuente: %s", (_caso, referenciaOficial) => {
    const p = primero(conDominio(DOMINIO, { proximos: [proximo({ referenciaOficial })] }));
    expect(p.referencia.tipo).toBe("TEXTO");
    expect(p.fuente).toBeNull();
  });

  it("la especie sin dominio (null): el https de un emisor sale como texto y sin fuente", () => {
    const p = primero(conDominio(null, { proximos: [proximo({ referenciaOficial: "https://emisor-ficticio.test/ir/aviso" })] }));
    expect(p.referencia.tipo).toBe("TEXTO");
    expect(p.fuente).toBeNull();
  });

  it("usa el dominio de la especie QUE LE TOCA: la referencia de otra especie con otro dominio no es enlace aquí", () => {
    // La especie A tiene el dominio del emisor B; la referencia es del emisor A (ficticio): no es enlace.
    const p = primero(conDominio("otro-emisor-ficticio.test", { proximos: [proximo({ referenciaOficial: "https://emisor-ficticio.test/ir/aviso" })] }));
    expect(p.referencia.tipo).toBe("TEXTO");
    const q = primero(conDominio("otro-emisor-ficticio.test", { proximos: [proximo({ referenciaOficial: "https://otro-emisor-ficticio.test/ir/aviso" })] }));
    expect(q.fuente).toBe("EMISOR");
  });

  it("el tipo de la fuente del decreto admite EMISOR (y el rótulo de la vista, también)", () => {
    const fuentes: readonly FuenteDecreto[] = ["SFC", "BVC", "EMISOR", null];
    expect(fuentes).toHaveLength(4);
  });
});

describe("armarDividendos · el resto", () => {
  it("con ex pasada y pago desde hoy va como PAGO_PENDIENTE, después de los próximos no: antes, por su ex", () => {
    const pend = proximo({ id: "pend", fechaEx: dia("2027-06-10"), fechaPago: dia("2027-06-20") });
    const luego = proximo({ id: "luego", fechaEx: dia("2027-09-01"), fechaPago: dia("2027-09-15") });
    const r = ok(armarDividendos(conAcciones({ proximos: [luego], pagosPendientes: [pend] }))).proximos;
    expect(r.map((p) => [p.id, p.clase])).toEqual([["pend", "PAGO_PENDIENTE"], ["luego", "PROXIMO"]]);
  });

  it("deja fuera lo de otra especie, y lo que no le toca a su lista (ex pasada en próximos; ex futura o pago pasado en pendientes)", () => {
    const r = ok(armarDividendos(conAcciones({
      proximos: [proximo({ id: "otra", instrumentoId: B }), proximo({ id: "vieja", fechaEx: dia("2027-06-01") }), proximo({ id: "buena" })],
      pagosPendientes: [proximo({ id: "pagada", fechaEx: dia("2027-05-01"), fechaPago: dia("2027-06-01") }), proximo({ id: "futura", fechaEx: dia("2027-06-20") })],
    }))).proximos;
    expect(r.map((p) => p.id)).toEqual(["buena"]);
  });

  it("sin acciones al cierre previo a la ex (o con tenencia negativa) no hay bruto estimado: null, no un 0", () => {
    const r = ok(armarDividendos(conAcciones({ proximos: [proximo({ id: "cero", tenencia: 0n, brutoEstimado: D(0) }), proximo({ id: "neg", cuota: 2, tenencia: -2n, brutoEstimado: null })] }))).proximos;
    expect(r.map((p) => p.brutoEstimado)).toEqual([null, null]);
  });
});

describe("armarDividendos · lo pagado por año", () => {
  const pagos = [
    dividendo({ id: "p1", fechaPago: dia("2026-04-06"), montoNeto: D(10.8) }),
    dividendo({ id: "p2", fechaPago: dia("2026-10-05"), montoNeto: D(9.9) }),
    dividendo({ id: "p3", fechaPago: dia("2027-04-15"), montoNeto: D(33) }),
    dividendo({ id: "p4", fechaPago: dia("2027-05-20"), tipo: "EXTRAORDINARIO", montoNeto: D(7) }),
    dividendo({ id: "fr", fechaPago: dia("2027-03-01"), tipo: "FRACCION_ESCISION", montoNeto: D(500) }),
  ];

  it("por año, el más reciente arriba, con sus pagos, su neto y su último pago; la fracción de una escisión no es un dividendo", () => {
    const r = ok(armarDividendos(conAcciones({ dividendos: pagos }))).pagadoPorAnio;
    expect(r.map((a) => [a.anio, a.pagos, a.neto.toString(), iso(a.ultimoPago!)])).toEqual([[2027, 2, "40", "2027-05-20"], [2026, 2, "20.7", "2026-10-05"]]);
    expect(r[0]!.detalle.map((x) => [iso(x.fechaPago), x.neto.toString()])).toEqual([["2027-05-20", "7"], ["2027-04-15", "33"]]);
  });

  it("un pago con fecha posterior a hoy no cuenta como pagado", () => {
    const r = ok(armarDividendos(conAcciones({ dividendos: [...pagos, dividendo({ id: "futuro", fechaPago: dia("2027-06-16"), montoNeto: D(99) })] }))).pagadoPorAnio;
    expect(r[0]!.neto.toString()).toBe("40");
  });

  it("IGUALDAD con D2: los últimos 12 meses son exactamente `pagadoNeto` del panel para esta especie", () => {
    const d = conAcciones({ dividendos: pagos });
    const delPanel = pagadoNeto(pagos.map((p) => ({ instrumentoId: A, tipo: p.tipo, fechaPago: p.fechaPago, montoNeto: p.montoNeto })), d.hoy).porEspecie.find((e) => e.instrumentoId === A)!;
    expect(ok(armarDividendos(d)).ultimos12Meses).toEqual(delPanel);
  });

  it("IGUALDAD con D2: la suma de los años dentro de los 12 meses coincide con `pagadoNeto` a la ventana de cada año", () => {
    const d = conAcciones({ dividendos: pagos });
    const porAnio = ok(armarDividendos(d)).pagadoPorAnio;
    const todos: PagoCobrado[] = pagos.map((p) => ({ instrumentoId: A, tipo: p.tipo, fechaPago: p.fechaPago, montoNeto: p.montoNeto }));
    const total = pagadoNeto(todos, d.hoy, 120).porEspecie.find((e) => e.instrumentoId === A)!;
    expect([porAnio.reduce((s, a) => s + a.pagos, 0), porAnio.reduce((s, a) => s.add(a.neto), D(0)).toString()]).toEqual([total.pagos, total.neto.toString()]);
  });

  it("sin pagos: lista vacía y 12 meses null (no un 0)", () => {
    const r = ok(armarDividendos(conAcciones({ dividendos: [], proximos: [proximo()] })));
    expect([r.pagadoPorAnio, r.ultimos12Meses, r.proximos.length]).toEqual([[], null, 1]);
  });
});

describe("armarDividendos · estado «por verificar» (los hallazgos y chips de D2)", () => {
  const decretosA = [decretoHoja({ id: "dA1", fechaEx: dia("2027-06-16"), fechaPago: dia("2027-06-30"), valorPorAccion: D(25) })];

  it("el decreto lleva los chips de D2 del evento de Yahoo a ±5 días de su fecha ex: ✓ si el valor cuadra, «por verificar» si no", () => {
    const cuadra = ok(armarDividendos(conAcciones({ proximos: [proximo({ fechaEx: dia("2027-06-16") })], decretos: decretosA, yahoo: [filaYahoo(A, "2027-06-15", 25)] }))).proximos[0]!;
    expect(cuadra.chips.map((c) => [c.texto, c.tono])).toContainEqual(["✓ Cuadra con el decreto", "ok"]);
    const distinto = ok(armarDividendos(conAcciones({ proximos: [proximo({ fechaEx: dia("2027-06-16") })], decretos: decretosA, yahoo: [filaYahoo(A, "2027-06-15", 31)] }))).proximos[0]!;
    expect(distinto.chips.find((c) => c.tono === "med")?.texto).toBe("! Valor atípico frente al decreto · por verificar");
    expect(distinto.notas).toEqual(["El decreto dice $ 25."]);
  });

  it("sin evento de Yahoo cerca, no hay chips: nada que verificar, nada inventado", () => {
    const p = ok(armarDividendos(conAcciones({ proximos: [proximo({ fechaEx: dia("2027-06-16") })], decretos: decretosA, yahoo: [filaYahoo(A, "2027-03-01", 25)] }))).proximos[0]!;
    expect([p.chips, p.notas]).toEqual([[], []]);
  });

  it("un pago que todavía no llega (pago ≥ hoy) no se marca «sin pago de Trii»: aún no le toca", () => {
    const pend = proximo({ id: "pend", fechaEx: dia("2027-06-10"), fechaPago: dia("2027-06-20") });
    const d = conAcciones({ pagosPendientes: [pend], decretos: [decretoHoja({ id: "pend", fechaEx: dia("2027-06-10"), fechaPago: dia("2027-06-20") })], yahoo: [filaYahoo(A, "2027-06-10", 25)] });
    const p = ok(armarDividendos(d)).proximos[0]!;
    expect(p.chips.map((c) => c.texto).some((t) => t.includes("Sin pago de Trii"))).toBe(false);
    expect(p.chips.map((c) => c.texto)).toContain("✓ Cuadra con el decreto");
  });
});

describe("armarDividendos · IGUALDAD con el panel de D2 para esta especie", () => {
  // El panel arma TODAS las especies juntas; la hoja, solo la suya. Lo de A debe ser idéntico.
  const hoy = dia("2027-06-15");
  const decretosDe = (instrumentoId: string, ex: string, valor: number, id: string): DecretoHoja => decretoHoja({ id, instrumentoId, fechaEx: dia(ex), fechaPago: dia(ex), valorPorAccion: D(valor) });
  const decretos = [decretosDe(A, "2027-03-23", 40, "a1"), decretosDe(A, "2027-06-16", 45, "a2"), decretosDe(B, "2027-03-23", 8, "b1")];
  const yahoo = [filaYahoo(A, "2027-03-23", 40), filaYahoo(A, "2027-06-15", 50), filaYahoo(B, "2027-03-23", 8), filaYahoo(B, "2027-06-01", 3)];
  const cobrados: PagoCobrado[] = [
    { instrumentoId: A, tipo: "ORDINARIO", fechaPago: dia("2027-04-06"), montoNeto: D(3000) },
    { instrumentoId: B, tipo: "ORDINARIO", fechaPago: dia("2027-04-06"), montoNeto: D(100) },
  ];
  const movimientos = new Map([[A, [{ fecha: dia("2027-01-04"), cantidad: 100n }]], [B, [{ fecha: dia("2027-01-04"), cantidad: 20n }]]]);

  const panel = () => {
    const entradaDecretos: DecretoEntrada[] = decretos.map((x, i) => ({ id: x.id, instrumentoId: x.instrumentoId, cuota: i + 1, valorPorAccion: x.valorPorAccion, fechaAnuncio: x.fechaAnuncio, fechaEx: x.fechaEx, fechaPago: x.fechaPago }));
    const pagado = pagadoNeto(cobrados, hoy);
    return aVistaDividendos({
      hoy, nemotecnicos: new Map([[A, "FICTICIA-A"], [B, "FICTICIA-B"]]), pagado,
      rentabilidades: rentabilidades(pagado, new Map([[A, D(10000)], [B, D(500)]])),
      proyeccion: proyectar({ decretos: entradaDecretos, movimientos }, hoy, 12),
      controlados: controlar({ eventos: eventosVigentes(yahoo), cobrados, decretos: entradaDecretos, movimientos }),
      horizonte: "1a",
    });
  };

  const hoja = () => especieViva({
    hoy,
    entradas: entradas([accion(A, 100, [], { movimientos: movimientos.get(A)! })]),
    dividendos: [dividendo({ id: "p1", fechaPago: dia("2027-04-06"), montoNeto: D(3000) })],
    decretos: decretos.filter((x) => x.instrumentoId === A).map((x, i) => ({ ...x, cuota: i === 0 ? 1 : 2 })),
    yahoo: yahoo.filter((y) => y.instrumentoId === A),
    proximos: [proximo({ id: "a2", fechaEx: dia("2027-06-16"), fechaPago: dia("2027-06-16"), valorPorAccion: D(45) })],
  });

  it("los chips y las notas de cada decreto son los de la fila del panel de su evento de Yahoo", () => {
    const evento = panel().yahoo.filas.find((f) => f.clave === `${A}@${yahoo[1]!.instante.getTime()}`)!; // el evento del 15-jun, a un día de la ex del decreto a2
    expect(evento.chips.length).toBeGreaterThan(0);
    const p = ok(armarDividendos(hoja())).proximos[0]!;
    expect(p.id).toBe("a2");
    // Lo mismo que el panel, salvo «Sin pago de Trii»: el pago de este decreto (16-jun) todavía no llega, y avisar que falta sería falso.
    expect(evento.chips.map((c) => c.texto)).toContain("! Sin pago de Trii en los 45 días siguientes · por verificar");
    expect(p.chips).toEqual(evento.chips.filter((c) => !c.texto.startsWith("! Sin pago de Trii")));
    expect(p.notas).toEqual(evento.notas);
  });

  it("los últimos 12 meses de la especie son la fila de A del pagado del panel (pagos, último pago y neto)", () => {
    const fila = panel().pagado.filas.find((f) => f.especie === "FICTICIA-A")!;
    const r = ok(armarDividendos(hoja())).ultimos12Meses!;
    expect([String(r.pagos), r.neto.toString()]).toEqual([fila.pagos, "3000"]);
    expect(fila.neto).toBe("$ 3.000");
  });

  it("la lectura de una sola especie no cambia lo de esa especie: con las filas de B mezcladas da lo mismo", () => {
    const solo = ok(armarDividendos(hoja()));
    const mezclada = ok(armarDividendos({ ...hoja(), yahoo, decretos, dividendos: [...hoja().dividendos] }));
    expect(mezclada.proximos.map((p) => [p.id, p.chips])).toEqual(solo.proximos.map((p) => [p.id, p.chips]));
  });
});

describe("armarDividendos · sin nada", () => {
  it("sin decretos, pagos ni eventos de Yahoo: datos insuficientes SIN_DECRETOS, no una sección vacía con ceros", () => {
    expect(armarDividendos(conAcciones({ dividendos: [] }))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_DECRETOS" });
  });

  it("con solo pagos (sin decretos próximos) la sección existe: los próximos van vacíos", () => {
    const r = ok(armarDividendos(conAcciones({ dividendos: [dividendo({ id: "p", fechaPago: dia("2027-04-06"), montoNeto: D(5) })] })));
    expect([r.proximos, r.pagadoPorAnio.length]).toEqual([[], 1]);
  });
});

describe("armarDividendos · DIV-USD: los decretos en USD van en la lista, con su moneda, sin convertir y sin tocar lo de pesos", () => {
  it("el USD sale en la lista con moneda USD, el valor en dólares, sin bruto en pesos y con el bruto en dólares; el de pesos no cambia", () => {
    const d = conAcciones({ proximos: [proximo()], decretos: [decretoHoja()], proximosUsd: [proximoUsd({ fechaEx: dia("2027-09-01"), fechaPago: dia("2027-09-15") })] });
    const lista = ok(armarDividendos(d)).proximos;
    expect(lista.map((p) => [p.id, p.moneda])).toEqual([["dec-1", "COP"], ["dec-usd", "USD"]]);
    const [cop, usd] = lista;
    if (cop!.moneda !== "COP" || usd!.moneda !== "USD") throw new Error("el orden o la moneda no son los esperados");
    expect([cop.valorPorAccion.toString(), cop.brutoEstimado!.toString(), cop.brutoEstimadoUsd]).toEqual(["25", "1500", null]);
    expect("valorPorAccionUsd" in cop).toBe(false);
    // El nombre dice la unidad: el valor en dólares es `valorPorAccionUsd`; `valorPorAccion` (pesos) no existe en la variante USD.
    expect([usd.valorPorAccionUsd.toString(), usd.brutoEstimado, usd.brutoEstimadoUsd!.toString(), usd.chips, usd.notas]).toEqual(["0.2", null, "12", [], []]);
    expect("valorPorAccion" in usd).toBe(false);
  });

  it("lo pagado, los últimos 12 meses y los chips de los de pesos son idénticos con y sin el decreto en USD", () => {
    const base = conAcciones({ proximos: [proximo()], decretos: [decretoHoja()], yahoo: [filaYahoo(A, "2027-07-08", 25)] });
    const con = conAcciones({ proximos: [proximo()], decretos: [decretoHoja()], yahoo: [filaYahoo(A, "2027-07-08", 25)], proximosUsd: [proximoUsd()], pagosPendientesUsd: [proximoUsd({ id: "p", fechaEx: dia("2027-06-10"), fechaPago: dia("2027-06-20") })] });
    const a = ok(armarDividendos(base));
    const b = ok(armarDividendos(con));
    expect(b.pagadoPorAnio).toEqual(a.pagadoPorAnio);
    expect(b.ultimos12Meses).toEqual(a.ultimos12Meses);
    expect(b.proximos.filter((p) => p.moneda === "COP")).toEqual(a.proximos);
  });

  it("solo decretos en USD: la sección existe (no es SIN_DECRETOS)", () => {
    const s = armarDividendos(especieViva({ proximosUsd: [proximoUsd()] }));
    expect(s.tipo).toBe("OK");
  });

  it("un pago pendiente en USD sale como PAGO_PENDIENTE con su moneda", () => {
    const p = proximoUsd({ id: "pend", fechaEx: dia("2027-06-10"), fechaPago: dia("2027-06-20") });
    const [x] = ok(armarDividendos(especieViva({ pagosPendientesUsd: [p] }))).proximos;
    expect([x!.clase, x!.moneda]).toEqual(["PAGO_PENDIENTE", "USD"]);
  });
});
