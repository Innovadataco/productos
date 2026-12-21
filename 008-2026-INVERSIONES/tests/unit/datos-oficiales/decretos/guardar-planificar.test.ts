// La parte pura del camino único de dividendo_decretado (fase C, C4a: src/datos-oficiales/decretos/guardar.ts).
// La base no impone la cadena de versiones (condición de C1): `planificar` debe morder una v2 sin v1, un número de
// versión que no sigue al anterior, un retiro sin sucesor, dos vigentes y una vigente que no es la última
// (CADENA_ROTA), y anular sin decreto (ANULACION_SIN_DECRETO). También la clave natural de la fila cruda y los conteos
// (la guarda del cruce por nombre de base se retiró en C5b). Datos inventados.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  claveDecreto, claveNaturalDecreto, contar, hayCambios, mismoContenido, planificar, planificarTodos,
  type DecretoResuelto, type VersionGuardada,
} from "@/datos-oficiales/decretos/guardar";
import type { DecretoLeido } from "@/datos-oficiales/decretos/filas";
import { ACEPTADAS, DOMINIO, DOMINIO_B, RECHAZADAS, SIN_DOMINIO } from "./dominio-emisor.casos";
import { referenciaAceptadaModelo } from "./dominio-emisor.mutantes";

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const DECRETO: DecretoLeido = {
  linea: 2, especie: "FICTA", tipo: "ORDINARIO", fechaAnuncio: dia("2021-03-17"), cuota: 1, valorPorAccion: "1873.204517", moneda: "COP",
  fechaEx: dia("2021-04-14"), fechaPago: dia("2021-04-21"), referencia: "sfc:FICT-4613", anulada: false, nota: null,
};
const guardada = (version: number, vigente: boolean, cambios: Partial<VersionGuardada> = {}): VersionGuardada => ({
  id: `dec-${version}`, instrumentoId: "ins-a", tipo: "ORDINARIO", fechaAnuncio: DECRETO.fechaAnuncio, cuota: 1, version, vigente,
  valorPorAccion: new Prisma.Decimal("1873.204517"), moneda: "COP", fechaEx: DECRETO.fechaEx, fechaPago: DECRETO.fechaPago, referenciaOficial: DECRETO.referencia,
  nota: null, anulada: false, filaFuenteId: `fila-${version}`, ...cambios,
});
const con = (c: Partial<DecretoLeido>): DecretoLeido => ({ ...DECRETO, ...c });
/** Los dominios de las especies (D-042: `planificarTodos` los recibe por instrumentoId; sin la clave o con null, la especie no tiene). */
type Dominios = ReadonlyMap<string, string | null>;
const planificarSinDominio = (resueltos: readonly DecretoResuelto[], versiones: ReadonlyMap<string, readonly VersionGuardada[]>) => planificarTodos(resueltos, versiones, new Map());

describe("decretos · planificar", () => {
  it("sin versiones: la v1; anular sin decreto no se puede", () => {
    expect(planificar([], DECRETO)).toEqual({ accion: "NUEVO", version: 1 });
    expect(planificar([], con({ anulada: true, nota: "x" }))).toEqual({ accion: "RECHAZO", codigo: "ANULACION_SIN_DECRETO" });
  });

  it("igual a la vigente (el valor como decimal: 1873.2045170 = 1873.204517): sin cambios, con la fila cruda de la vigente", () => {
    const v = [guardada(1, false, { valorPorAccion: new Prisma.Decimal("1.3719") }), guardada(2, true, { valorPorAccion: new Prisma.Decimal("1873.2045170") })];
    expect(planificar(v, DECRETO)).toEqual({ accion: "SIN_CAMBIOS", filaFuenteId: "fila-2" });
  });

  it("cualquier campo distinto de la vigente: la versión siguiente, que retira a la vigente", () => {
    const v = [guardada(1, false), guardada(2, false), guardada(3, true)];
    const cambios: Partial<DecretoLeido>[] = [
      { valorPorAccion: "1873.204518" }, { fechaEx: dia("2021-04-13") }, { fechaPago: dia("2021-04-22") }, { referencia: "sfc:FICT-4614" },
      { nota: "corregida" }, { anulada: true, nota: "registrado con la cuota equivocada" },
    ];
    for (const c of cambios) expect(planificar(v, con(c)), JSON.stringify(c)).toEqual({ accion: "NUEVA_VERSION", version: 4, retirarId: "dec-3" });
  });

  it("la moneda es contenido (DIV-USD): el mismo valor en USD en vez de COP es la versión siguiente; en la misma moneda, sin cambios", () => {
    const v = [guardada(1, true)];
    expect(planificar(v, con({ moneda: "USD" }))).toEqual({ accion: "NUEVA_VERSION", version: 2, retirarId: "dec-1" });
    expect(planificar([guardada(1, true, { moneda: "USD" })], con({ moneda: "USD" }))).toEqual({ accion: "SIN_CAMBIOS", filaFuenteId: "fila-1" });
    expect(planificar([guardada(1, true, { moneda: "USD" })], DECRETO)).toEqual({ accion: "NUEVA_VERSION", version: 2, retirarId: "dec-1" });
    expect(mismoContenido(guardada(1, true), con({ moneda: "USD" }))).toBe(false);
  });

  it("un decreto nuevo en USD es la v1 (la moneda no cambia la clave del decreto)", () => {
    expect(planificar([], con({ moneda: "USD" }))).toEqual({ accion: "NUEVO", version: 1 });
    expect(claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 1)).toBe(claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 1));
  });

  it("una anulación igual a la vigente anulada no escribe; volver a registrarla (anulada NO) es la versión siguiente", () => {
    const anulada = [guardada(1, false), guardada(2, true, { anulada: true, nota: "x" })];
    expect(planificar(anulada, con({ anulada: true, nota: "x" }))).toEqual({ accion: "SIN_CAMBIOS", filaFuenteId: "fila-2" });
    expect(planificar(anulada, DECRETO)).toEqual({ accion: "NUEVA_VERSION", version: 3, retirarId: "dec-2" });
  });

  it("CADENA_ROTA: v2 sin v1, un número que no sigue, repetido, retiro sin sucesor, dos vigentes o la vigente no es la última", () => {
    const rotas: Record<string, VersionGuardada[]> = {
      "v2 sin v1": [guardada(2, true)],
      "1 y 3": [guardada(1, false), guardada(3, true)],
      "1 repetida": [guardada(1, false), guardada(1, true)],
      "retiro sin sucesor": [guardada(1, false)],
      "todas retiradas": [guardada(1, false), guardada(2, false)],
      "dos vigentes": [guardada(1, true), guardada(2, true)],
      "vigente no es la última": [guardada(1, true), guardada(2, false)],
    };
    for (const [caso, versiones] of Object.entries(rotas)) {
      expect(planificar(versiones, DECRETO), caso).toEqual({ accion: "RECHAZO", codigo: "CADENA_ROTA" });
      expect(planificar([...versiones].reverse(), DECRETO), `${caso} (en otro orden)`).toEqual({ accion: "RECHAZO", codigo: "CADENA_ROTA" });
    }
  });

  it("mismoContenido compara valor, fechas, referencia, nota y anulada", () => {
    expect(mismoContenido(guardada(1, true), DECRETO)).toBe(true);
    expect(mismoContenido(guardada(1, true, { nota: "x" }), DECRETO)).toBe(false);
  });
});

describe("decretos · planificar el archivo y contar", () => {
  const resuelto = (instrumentoId: string, d: Partial<DecretoLeido>): DecretoResuelto => ({ instrumentoId, fila: { decreto: con(d), crudo: {} } });

  it("cada fila contra las versiones de SU clave (instrumento, tipo, anuncio, cuota); los rechazos salen con su línea", () => {
    const versiones = new Map([
      [claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 1), [guardada(1, true)]],
      [claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 2), [guardada(1, true, { cuota: 2 })]],
      [claveDecreto("ins-b", "ORDINARIO", DECRETO.fechaAnuncio, 1), [guardada(2, true)]],
    ]);
    const filas = [
      resuelto("ins-a", { linea: 2 }), // igual a la vigente
      resuelto("ins-a", { linea: 3, cuota: 2, nota: "otra" }), // cambio
      resuelto("ins-a", { linea: 4, cuota: 3 }), // nuevo
      resuelto("ins-a", { linea: 5, tipo: "EXTRAORDINARIO", anulada: true, nota: "x" }), // anula sin decreto
      resuelto("ins-b", { linea: 6 }), // cadena rota
    ];
    const r = planificarSinDominio(filas, versiones);
    expect(r.planes.map((p) => [p.resuelto.fila.decreto.linea, p.plan.accion])).toEqual([[2, "SIN_CAMBIOS"], [3, "NUEVA_VERSION"], [4, "NUEVO"]]);
    expect(r.hallazgos).toEqual([
      { linea: 5, columna: null, codigo: "ANULACION_SIN_DECRETO" },
      { linea: 6, columna: null, codigo: "CADENA_ROTA" },
    ]);
  });

  it("los conteos separan nuevas, versiones, anulaciones y sin cambios", () => {
    const versiones = new Map([
      [claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 1), [guardada(1, true)]],
      [claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 2), [guardada(1, true, { cuota: 2 })]],
      [claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 3), [guardada(1, true, { cuota: 3 })]],
    ]);
    const { planes } = planificarSinDominio([
      resuelto("ins-a", { linea: 2 }), resuelto("ins-a", { linea: 3, cuota: 2, valorPorAccion: "4.6137" }),
      resuelto("ins-a", { linea: 4, cuota: 3, anulada: true, nota: "x" }), resuelto("ins-a", { linea: 5, cuota: 4 }),
    ], versiones);
    const conteos = contar(planes);
    expect(conteos).toEqual({ filas: 4, nuevos: 1, versiones: 1, anulaciones: 1, sinCambios: 1 });
    expect(hayCambios(conteos)).toBe(true);
    expect(hayCambios({ filas: 3, nuevos: 0, versiones: 0, anulaciones: 0, sinCambios: 3 })).toBe(false);
  });
});

describe("decretos · clave natural de la fila cruda", () => {
  it("la clave natural: sha256 de la clave del decreto y la versión; otra versión u otra clave dan otra; el contenido no cuenta", () => {
    const k = claveNaturalDecreto("ins-a", DECRETO, 1);
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(claveNaturalDecreto("ins-a", con({ valorPorAccion: "4.6137", nota: "x" }), 1)).toBe(k);
    expect(new Set([k, claveNaturalDecreto("ins-a", DECRETO, 2), claveNaturalDecreto("ins-b", DECRETO, 1), claveNaturalDecreto("ins-a", con({ cuota: 2 }), 1),
      claveNaturalDecreto("ins-a", con({ tipo: "EXTRAORDINARIO" }), 1), claveNaturalDecreto("ins-a", con({ fechaAnuncio: dia("2021-03-18") }), 1)]).size).toBe(6);
  });

});

describe("decretos · la moneda del decreto (DIV-USD)", () => {
  const resuelto = (instrumentoId: string, d: Partial<DecretoLeido>): DecretoResuelto => ({ instrumentoId, fila: { decreto: con(d), crudo: {} } });
  const clave = (cuota: number, instrumentoId = "ins-a") => claveDecreto(instrumentoId, "ORDINARIO", DECRETO.fechaAnuncio, cuota);

  it("las cuotas del mismo decreto (especie, tipo y anuncio) en monedas distintas se rechazan, todas, con MONEDA_MEZCLADA y su línea", () => {
    const r = planificarSinDominio([resuelto("ins-a", { linea: 2, cuota: 1, moneda: "COP" }), resuelto("ins-a", { linea: 3, cuota: 2, moneda: "USD" })], new Map());
    expect(r.planes).toEqual([]);
    expect(r.hallazgos).toEqual([{ linea: 2, columna: null, codigo: "MONEDA_MEZCLADA" }, { linea: 3, columna: null, codigo: "MONEDA_MEZCLADA" }]);
  });

  it("una cuota nueva en otra moneda que la de las cuotas vigentes ya guardadas del mismo decreto también se rechaza", () => {
    const versiones = new Map([[clave(1), [guardada(1, true)]]]);
    const r = planificarSinDominio([resuelto("ins-a", { linea: 2, cuota: 2, moneda: "USD" })], versiones);
    expect(r.planes).toEqual([]);
    expect(r.hallazgos).toEqual([{ linea: 2, columna: null, codigo: "MONEDA_MEZCLADA" }]);
  });

  it("no es mezcla: todas las cuotas en la misma moneda; decretos distintos (otro anuncio, tipo o especie) en monedas distintas; una cuota anulada en otra moneda", () => {
    const mismaMoneda = planificarSinDominio([resuelto("ins-a", { linea: 2, cuota: 1, moneda: "USD" }), resuelto("ins-a", { linea: 3, cuota: 2, moneda: "USD" })], new Map());
    expect(mismaMoneda.hallazgos).toEqual([]);
    expect(mismaMoneda.planes).toHaveLength(2);
    const distintos = planificarSinDominio([
      resuelto("ins-a", { linea: 2, cuota: 1, moneda: "COP" }), resuelto("ins-a", { linea: 3, cuota: 1, moneda: "USD", fechaAnuncio: dia("2021-05-01") }),
      resuelto("ins-a", { linea: 4, cuota: 1, moneda: "USD", tipo: "EXTRAORDINARIO" }), resuelto("ins-b", { linea: 5, cuota: 1, moneda: "USD" }),
    ], new Map());
    expect(distintos.hallazgos).toEqual([]);
    const anulada = planificarSinDominio([resuelto("ins-a", { linea: 2, cuota: 1, moneda: "COP" }), resuelto("ins-a", { linea: 3, cuota: 2, moneda: "USD", anulada: true, nota: "x" })],
      new Map([[clave(2), [guardada(1, true, { cuota: 2, moneda: "USD" })]]]));
    expect(anulada.hallazgos).toEqual([]);
  });

  it("cambiar de moneda TODAS las cuotas de un decreto guardado es válido: cada una es su versión siguiente (la moneda es contenido, no clave)", () => {
    const versiones = new Map([[clave(1), [guardada(1, true)]], [clave(2), [guardada(1, true, { cuota: 2 })]]]);
    const r = planificarSinDominio([resuelto("ins-a", { linea: 2, cuota: 1, moneda: "USD" }), resuelto("ins-a", { linea: 3, cuota: 2, moneda: "USD" })], versiones);
    expect(r.hallazgos).toEqual([]);
    expect(r.planes.map((p) => p.plan)).toEqual([
      { accion: "NUEVA_VERSION", version: 2, retirarId: "dec-1" }, { accion: "NUEVA_VERSION", version: 2, retirarId: "dec-1" },
    ]);
  });
});

// INV-SPEC-17 / D-042 · la referencia contra el dominio del emisor de SU especie, al escribir. Los códigos nuevos van en la columna `referencia`.
describe("decretos · la referencia contra el dominio de la especie (D-042)", () => {
  const resuelto = (instrumentoId: string, d: Partial<DecretoLeido>): DecretoResuelto => ({ instrumentoId, fila: { decreto: con(d), crudo: {} } });
  const dominios = (...pares: readonly (readonly [string, string | null])[]): Dominios => new Map(pares);
  const codigoDe = (instrumentoId: string, referencia: string, d: Dominios, extra: Partial<DecretoLeido> = {}, versiones: ReadonlyMap<string, readonly VersionGuardada[]> = new Map()): string =>
    planificarTodos([resuelto(instrumentoId, { referencia, ...extra })], versiones, d).hallazgos.map((h) => `${h.linea}:${h.columna}:${h.codigo}`).join(",") || "ok";
  const A = dominios(["ins-a", DOMINIO]);

  it.each(ACEPTADAS.map((c) => [c.caso, c.referencia, c.con] as const))("con el dominio de la especie, se acepta: %s", (_caso, referencia) => {
    expect(codigoDe("ins-a", referencia, A)).toBe("ok");
  });

  it.each(RECHAZADAS.map((c) => [c.caso, c.referencia] as const))("con el dominio de la especie, se rechaza con REFERENCIA_FUERA_DEL_EMISOR en la columna referencia y la línea de la fila: %s", (_caso, referencia) => {
    expect(codigoDe("ins-a", referencia, A)).toBe("2:referencia:REFERENCIA_FUERA_DEL_EMISOR");
  });

  it("la especie SIN dominio guardado (null, o sin clave en el mapa): el https de un emisor se rechaza con EMISOR_SIN_DOMINIO; la SFC, la BVC y el radicado siguen valiendo", () => {
    for (const d of [dominios(["ins-a", null]), dominios(), dominios(["ins-b", DOMINIO])]) {
      for (const c of SIN_DOMINIO) expect(codigoDe("ins-a", c.referencia, d), c.caso).toBe(c.con === null ? "2:referencia:EMISOR_SIN_DOMINIO" : "ok");
    }
  });

  it("un dominio guardado INVÁLIDO (la base solo exige el formato) cuenta como ausente: un https bien formado de un emisor sale EMISOR_SIN_DOMINIO, no REFERENCIA_FUERA_DEL_EMISOR", () => {
    const ajena = "https://ir.empresa-ficticia.test/a";
    // Control: con un dominio guardado VÁLIDO esa misma referencia es de un host ajeno; por eso, abajo, la causa es el dominio guardado inválido y no el host.
    expect(codigoDe("ins-a", ajena, A)).toBe("2:referencia:REFERENCIA_FUERA_DEL_EMISOR");
    for (const guardado of ["com.co", "gov.co", "www.emisor-ficticio.test", "a-xn--b.test", "emisor"]) {
      expect(codigoDe("ins-a", ajena, dominios(["ins-a", guardado])), guardado).toBe("2:referencia:EMISOR_SIN_DOMINIO");
      // «emisor» (una sola etiqueta) no es un host https bien formado: esa referencia no es del emisor de nadie.
      if (guardado.includes(".")) expect(codigoDe("ins-a", `https://${guardado}/a`, dominios(["ins-a", guardado])), guardado).toBe("2:referencia:EMISOR_SIN_DOMINIO");
      // La SFC, la BVC y el radicado no dependen del dominio guardado.
      for (const oficial of ["https://www.superfinanciera.gov.co/ficticio/aviso", "https://www.bvc.com.co/a", "sfc:FICT-9"]) {
        expect(codigoDe("ins-a", oficial, dominios(["ins-a", guardado])), `${guardado} · ${oficial}`).toBe("ok");
      }
    }
    // Una referencia mal formada sigue siendo «fuera del emisor» aunque falte el dominio efectivo (no es una página que se pueda registrar).
    expect(codigoDe("ins-a", "http://ir.empresa-ficticia.test/a", dominios(["ins-a", "com.co"]))).toBe("2:referencia:REFERENCIA_FUERA_DEL_EMISOR");
  });

  it("con un dominio VÁLIDO y un host ajeno sigue REFERENCIA_FUERA_DEL_EMISOR; con dominio null y un https bien formado, EMISOR_SIN_DOMINIO", () => {
    expect(codigoDe("ins-a", "https://otro-emisor-ficticio.test/x", A)).toBe("2:referencia:REFERENCIA_FUERA_DEL_EMISOR");
    expect(codigoDe("ins-a", "https://emisor-ficticio.test/x", dominios(["ins-a", null]))).toBe("2:referencia:EMISOR_SIN_DOMINIO");
  });

  it("cada fila usa el dominio de SU especie: la referencia de A no sirve en B, ni la de B en A", () => {
    const dos = dominios(["ins-a", DOMINIO], ["ins-b", DOMINIO_B]);
    const refA = "https://emisor-ficticio.test/x";
    const refB = "https://otro-emisor-ficticio.test/x";
    const r = planificarTodos([resuelto("ins-a", { linea: 2, referencia: refA }), resuelto("ins-b", { linea: 3, referencia: refA }), resuelto("ins-a", { linea: 4, cuota: 2, referencia: refB }), resuelto("ins-b", { linea: 5, referencia: refB, cuota: 2 })], new Map(), dos);
    expect(r.hallazgos).toEqual([{ linea: 3, columna: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }, { linea: 4, columna: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }]);
    expect(r.planes.map((p) => p.resuelto.fila.decreto.linea)).toEqual([2, 5]);
  });

  it("los hallazgos NO repiten el dominio ni la referencia (solo línea, columna y código)", () => {
    const r = planificarTodos([resuelto("ins-a", { referencia: "https://otro-emisor-ficticio.test/x" })], new Map(), A);
    expect(r.hallazgos).toEqual([{ linea: 2, columna: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }]);
    expect(JSON.stringify(r.hallazgos)).not.toMatch(/ficticio|https|\.test/);
    const sin = planificarTodos([resuelto("ins-a", { referencia: "https://emisor-ficticio.test/x" })], new Map(), dominios(["ins-a", null]));
    expect(sin.hallazgos).toEqual([{ linea: 2, columna: "referencia", codigo: "EMISOR_SIN_DOMINIO" }]);
    expect(JSON.stringify(sin.hallazgos)).not.toMatch(/ficticio|https|\.test/);
  });

  it("una fila rechazada por la referencia no entra a los planes (todo o nada: el que llama no escribe nada con un solo hallazgo)", () => {
    const r = planificarTodos([resuelto("ins-a", { linea: 2, referencia: "https://otro-emisor-ficticio.test/x" })], new Map(), A);
    expect(r.planes).toEqual([]);
    expect(r.hallazgos).toHaveLength(1);
  });

  it("también un cambio de una versión ya guardada (v2) revisa la referencia: la comparación no es solo de lo nuevo", () => {
    const versiones = new Map([[claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 1), [guardada(1, true)]]]);
    expect(codigoDe("ins-a", "https://otro-emisor-ficticio.test/x", A, {}, versiones)).toBe("2:referencia:REFERENCIA_FUERA_DEL_EMISOR");
    expect(codigoDe("ins-a", "https://ir.emisor-ficticio.test/x", A, {}, versiones)).toBe("ok");
  });

  describe("la anulación (D-042): se exime de la comparación SOLO con la referencia idéntica, byte a byte, a la de la versión que reemplaza", () => {
    const REF_VIEJA = "https://otro-emisor-ficticio.test/vieja";
    const vigenteConViejaReferencia = new Map([[claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 1), [guardada(1, true, { referenciaOficial: REF_VIEJA })]]]);
    const anular = (referencia: string, d: Dominios = A) => codigoDe("ins-a", referencia, d, { anulada: true, nota: "registrado con la cuota equivocada" }, vigenteConViejaReferencia);

    it("una referencia que ya no es del dominio (el dominio cambió o se guardó con otra regla) se puede anular si es IDÉNTICA a la de la versión que reemplaza", () => {
      expect(anular(REF_VIEJA)).toBe("ok");
      expect(planificarTodos([resuelto("ins-a", { referencia: REF_VIEJA, anulada: true, nota: "x" })], vigenteConViejaReferencia, A).planes[0]?.plan).toMatchObject({ accion: "NUEVA_VERSION", version: 2, retirarId: "dec-1" });
    });

    it("también si la especie ya no tiene dominio guardado (null)", () => {
      expect(anular(REF_VIEJA, dominios(["ins-a", null]))).toBe("ok");
    });

    it("con UNA byte de diferencia, pasa por la validación completa y se rechaza", () => {
      for (const distinta of [`${REF_VIEJA}2`, REF_VIEJA.replace("vieja", "viejo"), `${REF_VIEJA}?`, REF_VIEJA.replace("https", "http"), REF_VIEJA.toUpperCase(), `${REF_VIEJA}#`]) {
        expect(anular(distinta), distinta).toBe("2:referencia:REFERENCIA_FUERA_DEL_EMISOR");
      }
    });

    it("una referencia distinta que SÍ es del dominio se anula (pasa la validación completa)", () => {
      expect(anular("https://ir.emisor-ficticio.test/nueva")).toBe("ok");
      expect(anular("https://www.bvc.com.co/ficticio/nueva", dominios(["ins-a", null]))).toBe("ok");
    });

    it("sin dominio y con una referencia distinta de emisor: EMISOR_SIN_DOMINIO (no se exime)", () => {
      expect(anular("https://emisor-ficticio.test/nueva", dominios(["ins-a", null]))).toBe("2:referencia:EMISOR_SIN_DOMINIO");
    });

    it("la exención es SOLO de la anulación: una versión que no anula con la referencia idéntica a la vieja también se compara", () => {
      expect(codigoDe("ins-a", REF_VIEJA, A, { anulada: false, valorPorAccion: "99" }, vigenteConViejaReferencia)).toBe("2:referencia:REFERENCIA_FUERA_DEL_EMISOR");
    });

    it("la exención es de la referencia de la versión VIGENTE de esa cuota, no de cualquier versión ni de otra cuota", () => {
      const versiones = new Map([
        [claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 1), [guardada(1, false, { referenciaOficial: "https://otro-emisor-ficticio.test/v1" }), guardada(2, true, { referenciaOficial: "https://emisor-ficticio.test/v2" })]],
        [claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 2), [guardada(1, true, { cuota: 2, referenciaOficial: REF_VIEJA })]],
      ]);
      const anulada = (cuota: number, referencia: string) =>
        planificarTodos([resuelto("ins-a", { cuota, referencia, anulada: true, nota: "x" })], versiones, A).hallazgos.map((h) => h.codigo).join(",") || "ok";
      expect(anulada(1, "https://otro-emisor-ficticio.test/v1")).toBe("REFERENCIA_FUERA_DEL_EMISOR"); // la de la v1 (retirada) no exime
      expect(anulada(1, REF_VIEJA)).toBe("REFERENCIA_FUERA_DEL_EMISOR"); // la de la cuota 2 no exime a la cuota 1
      expect(anulada(1, "https://emisor-ficticio.test/v2")).toBe("ok"); // la vigente, idéntica (y además es del dominio)
      expect(anulada(2, REF_VIEJA)).toBe("ok");
    });

    it("anular sin decreto sigue siendo ANULACION_SIN_DECRETO (la exención no inventa un decreto que anular)", () => {
      const r = planificarTodos([resuelto("ins-a", { referencia: REF_VIEJA, anulada: true, nota: "x" })], new Map(), A);
      expect(r.hallazgos.map((h) => h.codigo)).toContain("ANULACION_SIN_DECRETO");
    });

    it("MUTACIÓN propia de la exención: con la regla correcta (idéntica, byte a byte) las pruebas de arriba pasan; con cualquiera de las otras reglas parecidas, alguna se rompe", () => {
      // Un modelo corto de «qué hace planificarTodos con la referencia de una anulación», con la exención como pieza intercambiable.
      const exenciones: Readonly<Record<string, (referencia: string, vigente: string) => boolean>> = {
        identica: (r, v) => r === v,
        cualquierAnulacion: () => true,
        porPrefijo: (r, v) => r.startsWith(v),
        sinMayusculas: (r, v) => r.toLowerCase() === v.toLowerCase(),
        recortada: (r, v) => r.trim() === v.trim(),
        sinConsulta: (r, v) => r.split("?")[0] === v.split("?")[0],
        sinAncla: (r, v) => r.split("#")[0] === v.split("#")[0],
      };
      const veredicto = (exenta: (r: string, v: string) => boolean, referencia: string): "ok" | "FUERA" => (exenta(referencia, REF_VIEJA) || referenciaAceptadaModelo(referencia, DOMINIO) !== null ? "ok" : "FUERA");
      const casos: readonly (readonly [string, "ok" | "FUERA"])[] = [
        [REF_VIEJA, "ok"], ["https://ir.emisor-ficticio.test/nueva", "ok"],
        [`${REF_VIEJA}2`, "FUERA"], [REF_VIEJA.replace("vieja", "viejo"), "FUERA"], [`${REF_VIEJA}?`, "FUERA"], [`${REF_VIEJA}#`, "FUERA"], [REF_VIEJA.replace("https", "http"), "FUERA"],
        [REF_VIEJA.toUpperCase(), "FUERA"], [` ${REF_VIEJA}`, "FUERA"], [`${REF_VIEJA} `, "FUERA"], ["https://otro-emisor-ficticio.test/x", "FUERA"],
      ];
      const fallan = (exenta: (r: string, v: string) => boolean) => casos.filter(([r, esperado]) => veredicto(exenta, r) !== esperado).map(([r]) => r);
      expect(fallan(exenciones["identica"]!)).toEqual([]);
      for (const [nombre, exenta] of Object.entries(exenciones).filter(([n]) => n !== "identica")) expect(fallan(exenta).length, nombre).toBeGreaterThan(0);
    });
  });
});

// INV-SPEC-17 / D-042 (decisión de Fábrica Inv) · SIN_CAMBIOS no revalida la referencia: una fila IDÉNTICA a la versión vigente (referencia incluida) no es una
// escritura nueva, así que sale SIN_CAMBIOS aunque el dominio vigente de la especie ya no la acepte (coherente con la exención de la anulación idéntica).
// Cualquier cambio de la referencia pasa por la validación completa.
describe("decretos · SIN_CAMBIOS y el dominio del emisor (D-042)", () => {
  const REF_VIEJA = "https://otro-emisor-ficticio.test/vieja";
  const resuelto = (d: Partial<DecretoLeido>): DecretoResuelto => ({ instrumentoId: "ins-a", fila: { decreto: con({ referencia: REF_VIEJA, ...d }), crudo: {} } });
  const versiones = new Map([[claveDecreto("ins-a", "ORDINARIO", DECRETO.fechaAnuncio, 1), [guardada(1, true, { referenciaOficial: REF_VIEJA })]]]);
  const dominios = (dominio: string | null): Dominios => new Map([["ins-a", dominio]]);
  const planificarCon = (d: Partial<DecretoLeido>, dominio: string | null) => planificarTodos([resuelto(d)], versiones, dominios(dominio));

  it("la fila idéntica a la vigente sale SIN_CAMBIOS aunque el dominio de la especie ya no acepte su referencia (otro dominio, o ninguno)", () => {
    for (const dominio of [DOMINIO, DOMINIO_B, null]) {
      const r = planificarCon({}, dominio);
      expect(r.hallazgos, String(dominio)).toEqual([]);
      expect(r.planes.map((p) => p.plan), String(dominio)).toEqual([{ accion: "SIN_CAMBIOS", filaFuenteId: "fila-1" }]);
    }
  });

  it("con UN campo distinto (la referencia o cualquier otro), pasa por la validación completa: la referencia vieja ya no vale y se rechaza", () => {
    expect(planificarCon({ valorPorAccion: "99" }, DOMINIO).hallazgos).toEqual([{ linea: 2, columna: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }]);
    expect(planificarCon({ nota: "corregida" }, null).hallazgos).toEqual([{ linea: 2, columna: "referencia", codigo: "EMISOR_SIN_DOMINIO" }]);
    expect(planificarCon({ referencia: `${REF_VIEJA}2` }, DOMINIO).hallazgos).toEqual([{ linea: 2, columna: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }]);
    expect(planificarCon({ referencia: "https://ir.emisor-ficticio.test/nueva" }, DOMINIO).planes.map((p) => p.plan)).toEqual([{ accion: "NUEVA_VERSION", version: 2, retirarId: "dec-1" }]);
  });

  it("solo exime lo idéntico a la VIGENTE: una fila nueva (sin versiones) con esa misma referencia sí se rechaza", () => {
    const r = planificarTodos([resuelto({})], new Map(), dominios(DOMINIO));
    expect(r.hallazgos).toEqual([{ linea: 2, columna: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }]);
  });
});
