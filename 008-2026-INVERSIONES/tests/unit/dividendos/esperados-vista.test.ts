// INV-SPEC-18 · F4 (ROJO) · el serializador de los movimientos esperados para /dividendos: `aVistaEsperados(resultado, nemotecnicos, hoy)` → `SeccionEsperadosVista`.
// Puro (sin base, reloj ni `@prisma/client`) y solo texto (sin Decimal, Date ni bigint). Reglas: COP con retención APRENDIDA dice de dónde sale; SIN_DATO pone el
// neto igual al bruto pero lo llama «sin retención: por confirmar» y NUNCA «neto»; USD con TRM provisional dice de qué día es; USD sin ninguna TRM muestra el bruto en
// dólares y «—» de neto (nunca «$ 0»); lo vencido lo dice; los descartes y lo por revisar van al aviso solo con su conteo. Los textos se IMPORTAN de
// `@/esperados/textos` (los nuevos, por nombre): nada de frases copiadas aquí. `datosEsperados` (datos.ts) lee y arma, y un fallo de la lectura se vuelve un ERROR sin
// el mensaje del sistema. Controles positivos: los que no dependen de lo nuevo (fábricas, recorrido de «solo texto», lo que ya hace el cálculo) pasan hoy.
import { describe, expect, it } from "vitest";
import { dolares, NOTA_USD_SIN_CONVERTIR } from "@/datos-oficiales/decretos/moneda";
import { diaIso } from "@/esperados/trm";
import { PROVISIONAL_SIN_TRM, RETENCION_ESTIMADA_NOTA, RETENCION_POR_CONFIRMAR, etiquetaProvisional } from "@/esperados/textos";
import { textoPesos } from "@/operar/simulador/textos";
import { fecha } from "@/app/tablero/formato";
import { D, dia, FICT_A } from "../esperados/apoyo";
import {
  aprendidaEnPesos, baseFalsa, CALCULADO_EN, cargarModulo, filaDeBase, fuenteDe, funcionNueva, guardado, HOY, noEsTexto, porDefectoEnPesos, resultado, textoNuevo,
  textosDe, unido, usdProvisional, usdSinTrm, type ResultadoUnionF4,
} from "./apoyo/esperados.ficticio";

interface EsperadoVista {
  readonly clave: string;
  readonly especie: string;
  readonly cuota: unknown;
  readonly fechaEx: string;
  readonly fechaPago: string;
  readonly acciones: string;
  readonly bruto: string | null;
  readonly retencion: string | null;
  readonly neto: string | null;
  readonly calculado: string;
  readonly etiquetas: readonly string[];
  readonly vencido: boolean;
}
type SeccionEsperadosVista =
  | { readonly tipo: "OK"; readonly filas: readonly EsperadoVista[]; readonly aviso: string | null; readonly vacio: string | null }
  | { readonly tipo: "ERROR"; readonly texto: string };
interface ModuloSerializar {
  aVistaEsperados(resultado: ResultadoUnionF4, nemotecnicos: ReadonlyMap<string, string>, hoy: Date): SeccionEsperadosVista;
}
interface ModuloDatos {
  datosEsperados(db: never, hoy: Date): Promise<SeccionEsperadosVista>;
}

const NEMOS = new Map([[FICT_A, "FICT-A"]]);
const serializar = async (r: ResultadoUnionF4, nemos: ReadonlyMap<string, string> = NEMOS, hoy: Date = HOY): Promise<SeccionEsperadosVista> =>
  (await cargarModulo<ModuloSerializar>("app/dividendos/serializar-esperados.ts", "@/app/dividendos/serializar-esperados")).aVistaEsperados(r, nemos, hoy);
async function filas(r: ResultadoUnionF4): Promise<readonly EsperadoVista[]> {
  const s = await serializar(r);
  if (s.tipo !== "OK") throw new Error(`debía ser OK y fue ERROR: ${s.texto}`);
  return s.filas;
}
const unica = async (r: ResultadoUnionF4): Promise<EsperadoVista> => {
  const f = await filas(r);
  expect(f).toHaveLength(1);
  return f[0]!;
};

describe("controles positivos (no dependen de lo nuevo)", () => {
  it("la fábrica entrega un esperado como lo lee leerEsperados: SIN_DATO, sus etiquetas y su hora de cálculo", () => {
    const g = guardado();
    expect(g.retencionOrigen).toBe("SIN_DATO");
    expect(g.etiquetas).toEqual([RETENCION_POR_CONFIRMAR]);
    expect(g.calculadoEn).toEqual(CALCULADO_EN);
    expect(g.netoCop?.eq(g.brutoCop!)).toBe(true);
  });

  it("un esperado vencido (pago antes de hoy) y uno futuro se distinguen en la fábrica", () => {
    expect(unido({ fechaPago: dia("2028-03-17") }).vencido).toBe(true);
    expect(unido().vencido).toBe(false);
  });

  it("el recorrido de «solo texto» muerde un Date, un bigint y un Decimal y deja pasar texto, números, nulos y listas", () => {
    expect(noEsTexto({ a: new Date(), b: 1n, c: D("1"), d: "x", e: [1, null, true] })).toEqual(["vista.a: Date", "vista.b: bigint", "vista.c: Decimal"]);
    expect(noEsTexto({ d: "x", e: [1, null, true, { f: "g" }] })).toEqual([]);
  });

  it("el formato de pantalla de una fecha es «15-abr-2028», no la fecha ISO", () => {
    expect(fecha(diaIso(dia("2028-04-14")))).toBe("14-abr-2028");
  });
});

describe("la sección: filas, vacío y aviso", () => {
  it("sin esperados unidos ni descartes: OK, sin filas, con el texto de vacío y sin aviso", async () => {
    const s = await serializar(resultado([]));
    expect(s).toEqual({ tipo: "OK", filas: [], aviso: null, vacio: textoNuevo("ESPERADOS_VACIO") });
  });

  it("con filas: el vacío es nulo y hay una fila por esperado, cada una con su clave distinta", async () => {
    const f = await filas(resultado([unido(), unido({ cuota: 2 })]));
    expect(f).toHaveLength(2);
    expect(new Set(f.map((x) => x.clave)).size).toBe(2);
    const s = await serializar(resultado([unido()]));
    expect(s).toMatchObject({ tipo: "OK", vacio: null });
  });

  it("el aviso: sin descartes ni por revisar, nulo; con descartes, el texto de avisoDescartados(n); con por revisar, el de avisoPorRevisar(n); con ambos, los dos", async () => {
    const descartados = funcionNueva<[number]>("avisoDescartados");
    const porRevisar = funcionNueva<[number]>("avisoPorRevisar");
    const sec = async (d: string[], r: number) => (await serializar(resultado([unido()], d, r))) as Extract<SeccionEsperadosVista, { tipo: "OK" }>;
    expect((await sec([], 0)).aviso).toBeNull();
    expect((await sec(["VERSION_DISTINTA", "CLAVE_DISTINTA"], 0)).aviso).toContain(descartados(2));
    expect((await sec([], 3)).aviso).toContain(porRevisar(3));
    const ambos = (await sec(["VERSION_DISTINTA", "CLAVE_DISTINTA"], 3)).aviso ?? "";
    expect(ambos).toContain(descartados(2));
    expect(ambos).toContain(porRevisar(3));
  });

  it("el aviso dice solo el conteo: ni los códigos de descarte ni los ids ni los valores del decreto", async () => {
    const u = unido({ decretoId: "fict-decreto-secreto-77" });
    const s = (await serializar(resultado([u], ["VERSION_DISTINTA", "MONTO_INCOHERENTE"], 1))) as Extract<SeccionEsperadosVista, { tipo: "OK" }>;
    const aviso = s.aviso ?? "";
    expect(aviso.length).toBeGreaterThan(0);
    for (const prohibido of ["VERSION_DISTINTA", "MONTO_INCOHERENTE", "fict-decreto-secreto-77", FICT_A, "17,5", "1.750"]) expect(aviso).not.toContain(prohibido);
  });

  it("sin esperados unidos pero con descartes: el vacío y el aviso van juntos", async () => {
    const s = (await serializar(resultado([], ["CLAVE_DISTINTA"], 0))) as Extract<SeccionEsperadosVista, { tipo: "OK" }>;
    expect(s.filas).toEqual([]);
    expect(s.vacio).toBe(textoNuevo("ESPERADOS_VACIO"));
    expect(s.aviso).toContain(funcionNueva<[number]>("avisoDescartados")(1));
  });
});

describe("la fila: datos, fechas y acciones", () => {
  it("la especie es el nemotécnico; una especie desconocida no rompe ni deja el id interno", async () => {
    expect((await unica(resultado([unido()]))).especie).toBe("FICT-A");
    const sin = await serializar(resultado([unido()]), new Map());
    if (sin.tipo !== "OK") throw new Error("OK");
    expect(sin.filas[0]!.especie.length).toBeGreaterThan(0);
    expect(sin.filas[0]!.especie).not.toBe(FICT_A);
  });

  it("las fechas van en el formato de pantalla (no ISO) y «calculado» sale de etiquetaCalculado con la hora de cálculo", async () => {
    const f = await unica(resultado([unido()]));
    expect(f.fechaEx).toBe(fecha(diaIso(dia("2028-03-10"))));
    expect(f.fechaPago).toBe(fecha(diaIso(dia("2028-04-14"))));
    expect(f.calculado).toBe(funcionNueva<[Date]>("etiquetaCalculado")(CALCULADO_EN));
    for (const t of [f.fechaEx, f.fechaPago, f.calculado]) expect(t).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("las acciones son la cantidad; si todavía puede cambiar (la ex no llegó), lo dice con ACCIONES_PUEDEN_CAMBIAR; si es fija, no", async () => {
    const fija = await unica(resultado([unido({ cantidad: 311n, cantidadFija: true })]));
    expect(fija.acciones).toContain("311");
    expect(fija.acciones).not.toContain(textoNuevo("ACCIONES_PUEDEN_CAMBIAR"));
    const variable = await unica(resultado([unido({ cantidad: 311n, cantidadFija: false })]));
    expect(variable.acciones).toContain("311");
    expect(variable.acciones).toContain(textoNuevo("ACCIONES_PUEDEN_CAMBIAR"));
  });

  it("un texto de especie con HTML o emojis pasa tal cual (lo escapa React al pintar)", async () => {
    const raro = '<b>FICT</b> & "x" 📈';
    const s = await serializar(resultado([unido()]), new Map([[FICT_A, raro]]));
    if (s.tipo !== "OK") throw new Error("OK");
    expect(s.filas[0]!.especie).toBe(raro);
  });
});

describe("pesos: COP con retención APRENDIDA, POR_DEFECTO y SIN_DATO", () => {
  it("APRENDIDA: bruto, retención y neto en pesos con textoPesos y la nota de la retención estimada; sin «por confirmar»", async () => {
    const f = await unica(resultado([unido(aprendidaEnPesos())]));
    expect(f.bruto).toBe(textoPesos(D("1750.00")));
    expect(f.retencion).toBe(textoPesos(D("140.00")));
    expect(f.neto).toBe(textoPesos(D("1610.00")));
    expect(f.etiquetas).toContain(RETENCION_ESTIMADA_NOTA);
    expect(f.etiquetas).not.toContain(RETENCION_POR_CONFIRMAR);
  });

  it("POR_DEFECTO: lleva la nota de la retención por defecto (no la de «último pago») y tampoco «por confirmar»", async () => {
    const f = await unica(resultado([unido(porDefectoEnPesos())]));
    expect(f.neto).toBe(textoPesos(D("1627.50")));
    expect(f.etiquetas).toContain(textoNuevo("RETENCION_POR_DEFECTO_NOTA"));
    expect(f.etiquetas).not.toContain(RETENCION_ESTIMADA_NOTA);
    expect(f.etiquetas).not.toContain(RETENCION_POR_CONFIRMAR);
  });

  it("SIN_DATO: el valor es el bruto, dice «sin retención: por confirmar» y ningún texto de la fila usa la palabra «neto»", async () => {
    const f = await unica(resultado([unido()]));
    expect(f.neto).toBe(f.bruto);
    expect(f.bruto).toBe(textoPesos(D("1750.00")));
    expect(f.etiquetas).toContain(RETENCION_POR_CONFIRMAR);
    for (const t of textosDe(f)) expect(t, `«${t}» no puede llamar neto a lo que no tiene retención`).not.toMatch(/neto/i);
  });

  it("ninguna etiqueta se repite (el «por confirmar» que ya trae la lectura no se duplica)", async () => {
    for (const u of [unido(), unido(aprendidaEnPesos()), unido(porDefectoEnPesos()), unido(usdProvisional()), unido(usdSinTrm())]) {
      const f = await unica(resultado([u]));
      expect(new Set(f.etiquetas).size, f.etiquetas.join(" | ")).toBe(f.etiquetas.length);
    }
  });
});

describe("dólares: con TRM provisional, con la TRM del día y sin ninguna", () => {
  it("USD con la TRM de otro día: el bruto convertido en pesos con textoPesos y la etiqueta «provisional: TRM del <fecha>»", async () => {
    const f = await unica(resultado([unido(usdProvisional())]));
    expect(f.bruto).toBe(textoPesos(D("100012.50")));
    expect(f.etiquetas).toContain(etiquetaProvisional(dia("2028-03-15")));
    expect(f.etiquetas).toContain(RETENCION_POR_CONFIRMAR);
  });

  it("USD con la TRM del día de pago: sin «provisional» y con la etiqueta de convertido de esa TRM", async () => {
    const f = await unica(resultado([unido(usdProvisional({ provisional: false, trmDesde: dia("2028-04-14"), etiquetas: [RETENCION_POR_CONFIRMAR] }))]));
    expect(f.etiquetas.join("|")).not.toMatch(/provisional/);
    expect(f.etiquetas).toContain(funcionNueva<[Date]>("etiquetaConvertido")(dia("2028-04-14")));
  });

  it("USD sin ninguna TRM: el bruto en dólares, la nota de «no se convierte», «provisional: sin TRM» y neto «—»; nunca «$ 0»", async () => {
    const f = await unica(resultado([unido(usdSinTrm())]));
    expect(f.bruto).toBe(dolares("25"));
    expect(f.neto).toBe("—");
    expect(f.etiquetas).toContain(NOTA_USD_SIN_CONVERTIR);
    expect(f.etiquetas).toContain(PROVISIONAL_SIN_TRM);
    for (const t of textosDe(f)) expect(t, t).not.toMatch(/\$ 0(?![\d.,])/);
  });
});

describe("lo vencido", () => {
  it("fechaPago antes de hoy: la fila dice vencido, con ETIQUETA_VENCIDO («sin confirmar»)", async () => {
    const f = await unica(resultado([unido({ fechaPago: dia("2028-03-17") })]));
    expect(f.vencido).toBe(true);
    expect(f.etiquetas).toContain(textoNuevo("ETIQUETA_VENCIDO"));
  });

  it("el día de pago es hoy: todavía no es vencido; uno futuro tampoco", async () => {
    for (const pago of [HOY, dia("2028-04-14")]) {
      const f = await unica(resultado([unido({ fechaPago: pago })]));
      expect(f.vencido, diaIso(pago)).toBe(false);
      expect(f.etiquetas).not.toContain(textoNuevo("ETIQUETA_VENCIDO"));
    }
  });
});

describe("solo texto, puro y sin prometer frescura", () => {
  it("toda la sección (con todos los casos) es texto, números y booleanos: ni Decimal, ni Date, ni bigint", async () => {
    const s = await serializar(resultado([unido(), unido(aprendidaEnPesos({ cuota: 2 })), unido(usdProvisional({ cuota: 3 })), unido(usdSinTrm({ cuota: 4 }))], ["CLAVE_DISTINTA"], 2));
    expect(noEsTexto(s)).toEqual([]);
    expect(() => JSON.stringify(s)).not.toThrow();
  });

  it("ningún texto de la sección promete frescura diaria", async () => {
    const s = await serializar(resultado([unido(), unido(usdSinTrm({ cuota: 4 }))], ["CLAVE_DISTINTA"], 2));
    for (const t of textosDe(s)) expect(t, t).not.toMatch(/cada d[ií]a|diari[oa]|se actualiza solo|en tiempo real/i);
  });

  it("el serializador es puro: no importa @prisma/client (ni como tipo), ni la base, y no lee el reloj", () => {
    const f = fuenteDe("app/dividendos/serializar-esperados.ts");
    expect(f).not.toMatch(/@prisma\/client/);
    expect(f).not.toMatch(/@\/lib\/db|server-only/);
    expect(f).not.toMatch(/new Date\(\s*\)|Date\.now\(/);
  });
});

// ───────────── datosEsperados (datos.ts): lee, une y arma ─────────────
const fechaAnuncio = dia("2028-02-20");
const decretoFila = { id: "fict-decreto-1", instrumentoId: FICT_A, tipo: "ORDINARIO", cuota: 1, fechaAnuncio, valorPorAccion: D("17.5"), moneda: "COP", fechaEx: dia("2028-03-10"), fechaPago: dia("2028-04-14"), version: 1, anulada: false, reemplazadoEn: null };

describe("datosEsperados(db, hoy)", () => {
  const modulo = async (): Promise<ModuloDatos> => {
    const m = await cargarModulo<ModuloDatos>("app/dividendos/datos.ts", "@/app/dividendos/datos");
    if (typeof m.datosEsperados !== "function") throw new Error("F4 rojo: src/app/dividendos/datos.ts aún no exporta datosEsperados (lo crea la fase verde).");
    return m;
  };

  it("devuelve solo los esperados unidos a su decreto vigente; el que apunta a otro decreto no sale y el aviso lo cuenta", async () => {
    const coherente = guardado();
    const ajena = guardado({ cuota: 2, fechaAnuncio: dia("2028-02-21"), decretoId: "fict-decreto-ajeno", cantidad: 7777n });
    const { db } = baseFalsa({ esperados: [filaDeBase(coherente), filaDeBase(ajena)], decretos: [decretoFila], instrumentos: [{ id: FICT_A, nemotecnico: "FICT-A", nombre: "Ficticia A" }] });
    const s = await (await modulo()).datosEsperados(db, HOY);
    if (s.tipo !== "OK") throw new Error(`debía ser OK: ${JSON.stringify(s)}`);
    expect(s.filas).toHaveLength(1);
    expect(s.aviso).toContain(funcionNueva<[number]>("avisoDescartados")(1));
    expect(JSON.stringify(s)).not.toContain("7.777");
    expect(noEsTexto(s)).toEqual([]);
  });

  it("un fallo de la lectura es un ERROR con el texto de ESPERADOS_ERROR, sin el mensaje del sistema ni la dirección de la base", async () => {
    const { db } = baseFalsa({ fallaEsperados: new Error("connect ECONNREFUSED postgres://usuario:clave@base.test/db") });
    const s = await (await modulo()).datosEsperados(db, HOY);
    expect(s).toEqual({ tipo: "ERROR", texto: textoNuevo("ESPERADOS_ERROR") });
  });

  it("sin ningún esperado guardado: OK con el texto de vacío", async () => {
    const { db } = baseFalsa({ decretos: [decretoFila] });
    expect(await (await modulo()).datosEsperados(db, HOY)).toEqual({ tipo: "OK", filas: [], aviso: null, vacio: textoNuevo("ESPERADOS_VACIO") });
  });

  it("datos.ts tiene `datosEsperados` y solo lee: no escribe en la base", () => {
    const f = fuenteDe("app/dividendos/datos.ts");
    expect(f).not.toMatch(/\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(|\$executeRaw/);
    expect(f).toMatch(/export async function datosEsperados\s*\(/);
  });

  it("control: datosDividendos conserva su firma y su cuerpo no sabe de esperados (no cambia ninguna cifra existente)", () => {
    const f = fuenteDe("app/dividendos/datos.ts");
    expect(f).toMatch(/export async function datosDividendos\(db: PrismaClient, hoy: Date, horizonte: ClaveHorizonte\): Promise<VistaDividendos>/);
    const desde = f.slice(f.indexOf("export async function datosDividendos"));
    expect(desde.split(/\n}\n/)[0]).not.toMatch(/esperad/i);
  });
});
