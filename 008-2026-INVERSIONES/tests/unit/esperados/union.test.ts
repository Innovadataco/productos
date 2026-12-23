// INV-SPEC-18 · F4 · ROJO: pruebas de `unirConDecreto(esperados, decretos, hoy)` de src/esperados/union.ts (el módulo aún no existe: hoy fallan todas por eso).
// Contrato: solo se evalúan las filas con estado ESPERADO; cada una se une a SU decreto vigente o se descarta con UN código (el primero que falla en el
// orden fijo: decreto, clave, contenido, fechas, monto). REVISAR no se pinta ni se descarta: se cuenta en `porRevisar`. Solo datos ficticios.
import { describe, expect, it } from "vitest";
import { D, F, FICT_B, dia } from "./apoyo";
import {
  CANTIDAD_BORDE, CASOS_DE_MOTIVO, HOY, MOTIVOS_ESPERADOS, brutoBorde, cargarUnion, decretoBase, decretos, entradaBordeExacto, entradaCoherente, esperadoDe,
  modeloUnion, unirEntrada, type EntradaUnion,
} from "./apoyo-union";

const unir = async (e: EntradaUnion) => unirEntrada(await cargarUnion(), e);

describe("el módulo y sus códigos", () => {
  it("exporta unirConDecreto y MOTIVOS_DESCARTE, con los 15 códigos del contrato en su orden (los 3 de montos, al final)", async () => {
    const m = await cargarUnion();
    expect(typeof m.unirConDecreto).toBe("function");
    expect(m.MOTIVOS_DESCARTE).toEqual(MOTIVOS_ESPERADOS);
    expect(new Set(m.MOTIVOS_DESCARTE).size).toBe(15);
  });
});

describe("la fila coherente se une", () => {
  it("un esperado con su decreto vigente: una unión, ningún descarte, ninguno por revisar", async () => {
    const e = entradaCoherente();
    const r = await unir(e);
    expect(r.descartados).toEqual([]);
    expect(r.porRevisar).toBe(0);
    expect(r.unidos).toHaveLength(1);
    expect(r.unidos[0]!.esperado).toEqual(e.esperados[0]);
    expect(r.unidos[0]!.decreto).toEqual(e.decretos.vigentes[0]);
  });

  it("une cada esperado con el decreto de SU id, aunque haya varios decretos en la lista", async () => {
    const d1 = decretoBase();
    const d2 = decretoBase({ id: "fict-decreto-2", cuota: 2 });
    const d3 = decretoBase({ id: "fict-decreto-3", instrumentoId: FICT_B });
    const r = await unir({ esperados: [esperadoDe(d3), esperadoDe(d1), esperadoDe(d2)], decretos: decretos([d1, d2, d3]), hoy: HOY });
    expect(r.unidos.map((u) => u.decreto.id)).toEqual(["fict-decreto-3", "fict-decreto-1", "fict-decreto-2"]);
    expect(r.descartados).toEqual([]);
  });

  it("el mismo día con otra hora cuenta como el mismo día (anuncio, ex y pago)", async () => {
    const d = decretoBase();
    const e = esperadoDe(d, { fechaAnuncio: new Date("2028-02-20T15:30:00Z"), fechaDerecho: new Date("2028-03-10T08:00:00Z"), fechaPago: new Date("2028-03-17T23:00:00Z") });
    const r = await unir({ esperados: [e], decretos: decretos([d]), hoy: HOY });
    expect(r.descartados).toEqual([]);
    expect(r.unidos).toHaveLength(1);
  });

  it("el valor y el bruto se comparan por valor, no por escala (17,500000 = 17,5; 1750,00 = 1750)", async () => {
    const d = decretoBase({ valorPorAccion: D("17.500000") });
    const e = esperadoDe(decretoBase(), { bruto: D("1750.00") });
    const r = await unir({ esperados: [e], decretos: decretos([d]), hoy: HOY });
    expect(r.descartados).toEqual([]);
    expect(r.unidos).toHaveLength(1);
  });

  it("ids con caracteres especiales (unicode, emoji, comillas SQL) se unen igual", async () => {
    const d = decretoBase({ id: "fict-decreto-ñ-😀-';--" });
    const r = await unir({ esperados: [esperadoDe(d)], decretos: decretos([d]), hoy: HOY });
    expect(r.unidos).toHaveLength(1);
    expect(r.descartados).toEqual([]);
  });

  it("un decreto en USD vigente también une (la moneda del esperado es la del decreto)", async () => {
    const d = decretoBase({ moneda: "USD" });
    const r = await unir({ esperados: [esperadoDe(d)], decretos: decretos([d]), hoy: HOY });
    expect(r.unidos).toHaveLength(1);
  });

  it("no muta la entrada: con todo congelado no lanza y nada cambia", async () => {
    const d = decretoBase();
    const e = esperadoDe(d);
    const malo = esperadoDe(d, { clave: "x" });
    const esperados = Object.freeze([Object.freeze(e), Object.freeze(malo)]);
    const dec = Object.freeze({ vigentes: Object.freeze([Object.freeze(d)]), anulados: Object.freeze([]) });
    const aTexto = (x: unknown): string => JSON.stringify(x, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
    const antes = aTexto([esperados, dec]);
    const r = await (await cargarUnion()).unirConDecreto(esperados, dec, HOY);
    expect(r.unidos).toHaveLength(1);
    expect(aTexto([esperados, dec])).toBe(antes);
  });
});

describe("un caso por motivo: cada mutación mínima da su código y solo ese", () => {
  it.each(CASOS_DE_MOTIVO.map((c) => [`${c.motivo} · ${c.nombre}`, c] as const))("%s", async (_n, caso) => {
    const r = await unir(caso.armar());
    expect(r.unidos).toEqual([]);
    expect(r.descartados).toEqual([caso.motivo]);
    expect(r.porRevisar).toBe(0);
  });

  it("la tabla cubre cada uno de los 15 motivos de MOTIVOS_DESCARTE al menos una vez", () => {
    expect(new Set(CASOS_DE_MOTIVO.map((c) => c.motivo))).toEqual(new Set(MOTIVOS_ESPERADOS));
  });

  it("el modelo de referencia de las pruebas coincide con la tabla (control de las propias pruebas)", () => {
    for (const c of CASOS_DE_MOTIVO) {
      const e = c.armar();
      expect(modeloUnion(e.esperados, e.decretos, e.hoy, new Set(), e.trmOficial).descartados, c.nombre).toEqual([c.motivo]);
    }
  });
});

describe("el decreto AJENO con un esperado coherente consigo mismo se descarta", () => {
  // La clave es el hash de la clave natural del propio esperado y el bruto es su valor × su cantidad: solo el cruce con el decreto lo delata.
  it("decretoId de un decreto de OTRA especie: ESPECIE_DISTINTA", async () => {
    const propio = decretoBase();
    const ajeno = decretoBase({ id: "fict-decreto-b", instrumentoId: FICT_B });
    const e = esperadoDe(propio, { decretoId: ajeno.id });
    expect(e.clave).toBe(esperadoDe(propio).clave);
    const r = await unir({ esperados: [e], decretos: decretos([propio, ajeno]), hoy: HOY });
    expect(r.unidos).toEqual([]);
    expect(r.descartados).toEqual(["ESPECIE_DISTINTA"]);
  });

  it("decretoId de un decreto de la MISMA especie y OTRA cuota: CUOTA_DISTINTA", async () => {
    const propio = decretoBase();
    const ajeno = decretoBase({ id: "fict-decreto-c2", cuota: 2 });
    const r = await unir({ esperados: [esperadoDe(propio, { decretoId: ajeno.id })], decretos: decretos([propio, ajeno]), hoy: HOY });
    expect(r.unidos).toEqual([]);
    expect(r.descartados).toEqual(["CUOTA_DISTINTA"]);
  });

  it("el ajeno no se une aunque el propio no esté en la lista: se evalúa contra el decreto que dice su id", async () => {
    const propio = decretoBase();
    const ajeno = decretoBase({ id: "fict-decreto-b", instrumentoId: FICT_B });
    const r = await unir({ esperados: [esperadoDe(propio, { decretoId: ajeno.id })], decretos: decretos([ajeno]), hoy: HOY });
    expect(r.descartados).toEqual(["ESPECIE_DISTINTA"]);
  });
});

describe("el orden fijo de las reglas: con dos fallas gana la primera", () => {
  it("decreto no vigente gana a una clave mala", async () => {
    const r = await unir({ esperados: [esperadoDe(decretoBase(), { clave: "x" })], decretos: decretos(), hoy: HOY });
    expect(r.descartados).toEqual(["DECRETO_NO_VIGENTE"]);
  });

  it("clave mala gana a una especie distinta", async () => {
    const r = await unir({ esperados: [esperadoDe(decretoBase(), { clave: "x" })], decretos: decretos([decretoBase({ instrumentoId: FICT_B })]), hoy: HOY });
    expect(r.descartados).toEqual(["CLAVE_DISTINTA"]);
  });

  it("especie gana a cuota; cuota gana a valor; valor gana a fechas; fechas gana a monto", async () => {
    const d = decretoBase();
    const caso = async (cambiosDecreto: Parameters<typeof decretoBase>[0], cambiosEsperado: Parameters<typeof esperadoDe>[1]) =>
      (await unir({ esperados: [esperadoDe(d, cambiosEsperado)], decretos: decretos([decretoBase(cambiosDecreto)]), hoy: HOY })).descartados;
    expect(await caso({ instrumentoId: FICT_B, cuota: 2 }, {})).toEqual(["ESPECIE_DISTINTA"]);
    expect(await caso({ cuota: 2, valorPorAccion: D("17.6") }, {})).toEqual(["CUOTA_DISTINTA"]);
    expect(await caso({ valorPorAccion: D("17.6"), fechaPago: dia("2028-03-18") }, {})).toEqual(["VALOR_DISTINTO"]);
    expect(await caso({ fechaPago: dia("2028-03-18") }, { bruto: D("1751") })).toEqual(["FECHAS_DISTINTAS"]);
  });

  it("un valor distinto también deja el monto incoherente con el decreto, y aun así el código es VALOR_DISTINTO", async () => {
    const d = decretoBase();
    const r = await unir({ esperados: [esperadoDe(d)], decretos: decretos([decretoBase({ valorPorAccion: D("17.6") })]), hoy: HOY });
    expect(r.descartados).toEqual(["VALOR_DISTINTO"]);
  });
});

describe("borde de 6 decimales y de más de 20 cifras del monto (bruto = valor × cantidad, exacto, como lo guarda el módulo)", () => {
  it("el producto exacto de un valor de 6 decimales por una cantidad de más de 2^53 se une", async () => {
    expect(brutoBorde().toFixed()).toMatch(/^\d{20,}\.\d{6}$/);
    const e = entradaBordeExacto();
    const r = await unir(e);
    expect(r.descartados).toEqual([]);
    expect(r.unidos).toHaveLength(1);
    expect(r.unidos[0]!.esperado.cantidad).toBe(CANTIDAD_BORDE);
  });

  it("el mismo bruto con 1 en el último decimal de diferencia (+0,000001 o −0,000001) es MONTO_INCOHERENTE", async () => {
    for (const c of CASOS_DE_MOTIVO.filter((x) => x.nombre.startsWith("borde de 6 decimales"))) {
      const r = await unir(c.armar());
      expect(r.unidos, c.nombre).toEqual([]);
      expect(r.descartados, c.nombre).toEqual(["MONTO_INCOHERENTE"]);
    }
  });

  it("un bruto que pasó por Number (se pierden cifras) no es el producto exacto: MONTO_INCOHERENTE", async () => {
    const d = decretoBase({ valorPorAccion: D("17.123457") });
    const e = esperadoDe(d, { cantidad: CANTIDAD_BORDE, bruto: D(Number(brutoBorde().toFixed()).toString()) });
    const r = await unir({ esperados: [e], decretos: decretos([d]), hoy: HOY });
    expect(r.descartados).toEqual(["MONTO_INCOHERENTE"]);
  });
});

describe("los estados distintos de ESPERADO no se muestran ni cuentan como descartes", () => {
  // Sin decreto a propósito: si se evaluaran, saldrían como DECRETO_NO_VIGENTE.
  it.each(["SIN_DERECHO", "ANULADO", "CONFIRMADO", "DESCONOCIDO", "esperado", ""])("estado «%s»: ni unidos, ni descartados, ni por revisar", async (estado) => {
    const r = await unir({ esperados: [esperadoDe(decretoBase(), { estado })], decretos: decretos(), hoy: HOY });
    expect(r).toEqual({ unidos: [], descartados: [], porRevisar: 0 });
  });

  it("con su decreto vigente y coherente tampoco se muestran (solo ESPERADO se pinta)", async () => {
    const d = decretoBase();
    for (const estado of ["SIN_DERECHO", "ANULADO", "CONFIRMADO", "REVISAR"]) {
      const r = await unir({ esperados: [esperadoDe(d, { estado })], decretos: decretos([d]), hoy: HOY });
      expect(r.unidos, estado).toEqual([]);
      expect(r.descartados, estado).toEqual([]);
    }
  });

  it("REVISAR no se pinta ni se descarta, pero se cuenta en porRevisar: 2 REVISAR → 2", async () => {
    const a = decretoBase();
    const b = decretoBase({ id: "fict-decreto-2", cuota: 2 });
    const r = await unir({ esperados: [esperadoDe(a, { estado: "REVISAR", motivo: "TENENCIA_NEGATIVA" }), esperadoDe(b, { estado: "REVISAR", motivo: "DECRETO_REPETIDO" })], decretos: decretos([a, b]), hoy: HOY });
    expect(r).toEqual({ unidos: [], descartados: [], porRevisar: 2 });
  });

  it("REVISAR cuenta aunque no tenga decreto (no se evalúa su unión) y sin mezclarse con los otros estados", async () => {
    const d = decretoBase();
    const r = await unir({
      esperados: [esperadoDe(d, { estado: "REVISAR" }), esperadoDe(d, { estado: "SIN_DERECHO" }), esperadoDe(d, { estado: "ANULADO" }), esperadoDe(d, { estado: "CONFIRMADO" }), esperadoDe(d)],
      decretos: decretos(), hoy: HOY,
    });
    expect(r.porRevisar).toBe(1);
    expect(r.unidos).toEqual([]);
    expect(r.descartados).toEqual(["DECRETO_NO_VIGENTE"]);
  });

  it("mezcla: ESPERADO coherente, ESPERADO malo y otros estados: solo los ESPERADO cuentan", async () => {
    const d = decretoBase();
    const malo = esperadoDe(d, { clave: "x" });
    const r = await unir({ esperados: [esperadoDe(d, { estado: "SIN_DERECHO" }), esperadoDe(d), esperadoDe(d, { estado: "CONFIRMADO" }), malo, esperadoDe(d, { estado: "REVISAR" })], decretos: decretos([d]), hoy: HOY });
    expect(r.unidos).toHaveLength(1);
    expect(r.descartados).toEqual(["CLAVE_DISTINTA"]);
    expect(r.porRevisar).toBe(1);
  });
});

describe("vencido: fechaPago < hoy (día de negocio); el mismo día no es vencido", () => {
  const conPago = (pago: Date) => {
    const d = decretoBase({ fechaPago: pago });
    return { esperados: [esperadoDe(d)], decretos: decretos([d]), hoy: HOY };
  };

  it("pago = hoy − 1 día: vencido", async () => {
    expect((await unir(conPago(dia("2028-03-19")))).unidos.map((u) => u.vencido)).toEqual([true]);
  });

  it("pago = hoy: NO vencido (el borde)", async () => {
    expect((await unir(conPago(F.hoy))).unidos.map((u) => u.vencido)).toEqual([false]);
  });

  it("pago = hoy + 1 día: NO vencido", async () => {
    expect((await unir(conPago(dia("2028-03-21")))).unidos.map((u) => u.vencido)).toEqual([false]);
  });

  it("la hora del reloj no mueve el borde: hoy con hora y pago ese mismo día NO es vencido; el día anterior sí", async () => {
    const tarde = new Date("2028-03-20T13:45:00Z");
    expect((await unir({ ...conPago(F.hoy), hoy: tarde })).unidos.map((u) => u.vencido)).toEqual([false]);
    expect((await unir({ ...conPago(dia("2028-03-19")), hoy: tarde })).unidos.map((u) => u.vencido)).toEqual([true]);
  });

  it("un pago futuro lejano y uno muy viejo", async () => {
    expect((await unir(conPago(dia("2030-01-01")))).unidos[0]!.vencido).toBe(false);
    expect((await unir(conPago(dia("2020-01-01")))).unidos[0]!.vencido).toBe(true);
  });

  it("un esperado vencido SIGUE uniéndose (vencido es una condición, no un descarte)", async () => {
    const r = await unir(conPago(dia("2028-03-01")));
    expect(r.unidos).toHaveLength(1);
    expect(r.descartados).toEqual([]);
  });
});

describe("descartados: solo códigos, sin ids ni valores", () => {
  it("cada elemento es uno de MOTIVOS_DESCARTE y el resultado serializado no trae ids, claves ni cifras de las filas descartadas", async () => {
    const m = await cargarUnion();
    const d = decretoBase({ id: "fict-id-secreto-77" });
    const malos = [
      esperadoDe(d, { clave: "clave-secreta-99" }),
      esperadoDe(d, { bruto: D("1751.0042") }),
      esperadoDe(decretoBase({ id: "fict-inexistente-55" })),
      esperadoDe(d, { cuota: 7 }),
    ];
    const r = m.unirConDecreto(malos, decretos([d]), HOY);
    expect(r.descartados).toHaveLength(4);
    for (const motivo of r.descartados) {
      expect(typeof motivo).toBe("string");
      expect(m.MOTIVOS_DESCARTE).toContain(motivo);
    }
    const texto = JSON.stringify(r);
    for (const secreto of ["fict-id-secreto-77", "clave-secreta-99", "1751.0042", "fict-inexistente-55", "fict-especie-a"]) expect(texto).not.toContain(secreto);
  });

  it("el resultado tiene exactamente las claves unidos, descartados y porRevisar", async () => {
    expect(Object.keys(await unir(entradaCoherente())).sort()).toEqual(["descartados", "porRevisar", "unidos"]);
  });
});

describe("entrada vacía, orden y volumen", () => {
  it("sin esperados: nada, con o sin decretos", async () => {
    const vacio = { unidos: [], descartados: [], porRevisar: 0 };
    expect(await unir({ esperados: [], decretos: decretos(), hoy: HOY })).toEqual(vacio);
    expect(await unir({ esperados: [], decretos: decretos([decretoBase()], [decretoBase({ anulada: true })]), hoy: HOY })).toEqual(vacio);
  });

  it("sin decretos: todo ESPERADO se descarta como DECRETO_NO_VIGENTE, uno por esperado", async () => {
    const d = decretoBase();
    const r = await unir({ esperados: [esperadoDe(d), esperadoDe(d, { cuota: 2 })], decretos: decretos(), hoy: HOY });
    expect(r.descartados).toEqual(["DECRETO_NO_VIGENTE", "DECRETO_NO_VIGENTE"]);
  });

  it("el orden de la salida conserva el de la entrada (unidos y descartados), sin reordenar por clave, fecha ni id", async () => {
    const d1 = decretoBase({ id: "fict-decreto-z", cuota: 3 });
    const d2 = decretoBase({ id: "fict-decreto-m", cuota: 1 });
    const d3 = decretoBase({ id: "fict-decreto-a", cuota: 2 });
    const entrada = [esperadoDe(d1), esperadoDe(d2, { clave: "x" }), esperadoDe(d2), esperadoDe(d3, { bruto: D("1") }), esperadoDe(d3), esperadoDe(d1, { clave: "y" })];
    const r = await unir({ esperados: entrada, decretos: decretos([d1, d2, d3]), hoy: HOY });
    expect(r.unidos.map((u) => u.decreto.id)).toEqual(["fict-decreto-z", "fict-decreto-m", "fict-decreto-a"]);
    expect(r.descartados).toEqual(["CLAVE_DISTINTA", "MONTO_INCOHERENTE", "CLAVE_DISTINTA"]);
  });

  it("dos corridas con la misma entrada dan el mismo resultado", async () => {
    const e = entradaCoherente();
    expect(await unir(e)).toEqual(await unir(e));
  });

  it("10 000 esperados contra 10 000 decretos se resuelven sin cuadrático (menos de 5 s) y con el conteo exacto", async () => {
    const m = await cargarUnion();
    const base = decretoBase();
    const ds = Array.from({ length: 10_000 }, (_v, i) => ({ ...base, id: `fict-decreto-${i}`, cuota: i + 1 }));
    const es = ds.map((d, i) => esperadoDe(d, i % 10 === 0 ? { clave: "x" } : {}));
    const t0 = performance.now();
    const r = m.unirConDecreto(es, decretos(ds), HOY);
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(r.unidos).toHaveLength(9000);
    expect(r.descartados).toHaveLength(1000);
    expect(r.descartados.every((x) => x === "CLAVE_DISTINTA")).toBe(true);
  });
});
