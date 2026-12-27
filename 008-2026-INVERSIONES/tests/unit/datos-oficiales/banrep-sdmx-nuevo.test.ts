// INV-SPEC-25 (parte B): el lector contra la FORMA del SDMX nuevo de BanRep (nsiws de SUAMECA). Todo ficticio y sin red:
// (b) la cabecera (un ID por mensaje que NO se compara; el dataflow y la agencia salen de Structure/StructureUsage/Ref);
// (c) la clave con MEASURE y REF_AREA=COL; (d) FREQ=D al ELEGIR (la mensual nunca entra ni cuenta como repetida);
// (d2) la fecha de la observación es solo AAAA-MM-DD (falla cerrado, sin lectura parcial); (g) ida y vuelta del CSV canónico,
// que conserva la `fuente` vieja del catálogo. Valores y fechas inventados (2027): nunca los de producción.
import { describe, expect, it } from "vitest";
import { serieDelCatalogo } from "@/datos-oficiales/catalogo";
import { exportarBanrep } from "@/datos-oficiales/fuentes/banrep-exportar";
import { leerSdmxBanrep } from "@/datos-oficiales/fuentes/banrep-sdmx";
import { serieBanrep } from "@/datos-oficiales/fuentes/banrep-series";
import { ENCABEZADO_CSV_SERIES, leerCsvSeries } from "@/datos-oficiales/series/csv-series";
import type { BuscarHttp } from "@/lib/http-acotado";
import {
  AGENCIA_FICTICIA, MENSAJE_IBR, MENSAJE_TPM, OBS_TPM, SERIE_TPM, SERIE_TPM_MENSUAL, bytesDe, sdmxFicticio, seriesIbr, utf8,
  type FormaRef, type MensajeFicticio, type SerieFicticia,
} from "./banrep.ficticio";

const TPM = serieBanrep("TPM")!;
const IBR = serieBanrep("IBR_3M_EA")!;
const DESDE = new Date(Date.UTC(2027, 2, 1));
const HASTA = new Date(Date.UTC(2027, 2, 31));
const HOY = new Date(Date.UTC(2027, 3, 13));
const dia = (d: number) => new Date(Date.UTC(2027, 2, d));

const tpm = (m: Partial<MensajeFicticio> = {}) => leerSdmxBanrep(bytesDe({ ...MENSAJE_TPM, ...m }), TPM, DESDE, HASTA);
const ibr = (series: readonly SerieFicticia[]) => leerSdmxBanrep(bytesDe({ ...MENSAJE_IBR, series }), IBR, DESDE, HASTA);
const texto = (s: string, serie = TPM) => leerSdmxBanrep(utf8(s), serie, DESDE, HASTA);
const fallo = (codigo: string) => ({ ok: false, codigo, detalle: null });
const valores = (r: ReturnType<typeof tpm>) => (r.ok ? r.valores.map((v) => v.valor) : r.codigo);
const DIARIA = ["7.31", "7.29", "13.47"];

describe("(b) cabecera: el dataflow sale de Structure/StructureUsage/Ref, no del message:ID", () => {
  it("la cabecera ficticia con la forma nueva se lee: ID por mensaje, dataflow y agencia en el Ref", () => {
    expect(sdmxFicticio(MENSAJE_TPM)).toContain('<Ref agencyID="BANREP.CIE" id="DF_TPM" version="1.0"/>');
    expect(valores(tpm())).toEqual(DIARIA);
    expect(valores(leerSdmxBanrep(bytesDe(MENSAJE_IBR), IBR, DESDE, HASTA))).toEqual(["6.913", "6.917", "12.437"]);
  });

  it.each(["IREF000001", "IREF987654", "x", "DF_IBR", "DF_TPM", "  IREF 4613  ", "ID con espacios y ñ"])("el message:ID (%s) no se compara con nada", (idMensaje) => {
    expect(valores(tpm({ idMensaje }))).toEqual(DIARIA);
  });

  it("un ID igual al dataflow pedido NO salva un Ref de otro dataflow (el ID ya no es el dataflow)", () => {
    expect(tpm({ idMensaje: "DF_TPM", dataflow: "DF_IBR" })).toEqual(fallo("BANREP_OTRO_DATAFLOW"));
  });

  it.each(["DF_IBR", "DF_TPM_X", "DF_TP", "df_tpm", " DF_TPM", "DF_TPM ", "DF_CBR_DAILY_HIST", ""])("un Ref@id distinto (%j): BANREP_OTRO_DATAFLOW", (dataflow) => {
    expect(tpm({ dataflow })).toEqual(fallo("BANREP_OTRO_DATAFLOW"));
  });

  it.each(["ESTAT", "BANREP", "banrep.cie", "BANREP.CIE ", "BANREP.CIE.X", ""])("una agencia distinta (%j): BANREP_OTRO_DATAFLOW", (agencia) => {
    expect(tpm({ agencia })).toEqual(fallo("BANREP_OTRO_DATAFLOW"));
  });

  it("el --archivo de la otra serie: la IBR contra un mensaje de la TPM y al revés", () => {
    expect(leerSdmxBanrep(bytesDe(MENSAJE_TPM), IBR, DESDE, HASTA)).toEqual(fallo("BANREP_OTRO_DATAFLOW"));
    expect(leerSdmxBanrep(bytesDe(MENSAJE_IBR), TPM, DESDE, HASTA)).toEqual(fallo("BANREP_OTRO_DATAFLOW"));
  });

  it.each([
    ["sin StructureUsage", { usoEstructura: "ausente" }],
    ["dos StructureUsage", { usoEstructura: "doble" }],
    ["StructureUsage sin Ref", { ref: "ausente" }],
    ["dos Ref", { ref: "doble" }],
    ["Ref con espacio de nombres (el Ref no lleva ninguno)", { ref: "con-espacio" }],
    ["Ref y otro hijo en el StructureUsage", { ref: "hijo-extra" }],
    ["Ref sin id", { ref: "sin-id" }],
    ["Ref sin agencyID", { ref: "sin-agencia" }],
  ] as readonly (readonly [string, { usoEstructura?: "ausente" | "doble"; ref?: FormaRef }])[])("%s: BANREP_NO_SDMX", (_caso, cambio) => {
    expect(tpm(cambio)).toEqual(fallo("BANREP_NO_SDMX"));
  });

  it("la forma vieja (el dataflow en el ID y un common:Structure/Ref, sin StructureUsage): BANREP_NO_SDMX", () => {
    const vieja = sdmxFicticio({ ...MENSAJE_TPM, idMensaje: "DF_TPM" }).replace(
      /<common:StructureUsage>.*?<\/common:StructureUsage>/,
      '<common:Structure><Ref agencyID="FICT" id="STES" version="3.0" /></common:Structure>',
    );
    expect(vieja).not.toContain("StructureUsage");
    expect(texto(vieja)).toEqual(fallo("BANREP_NO_SDMX"));
  });

  it("un StructureUsage de otro espacio de nombres (message en vez de common) no cuenta: BANREP_NO_SDMX", () => {
    const otro = sdmxFicticio(MENSAJE_TPM).replaceAll("common:StructureUsage", "message:StructureUsage");
    expect(texto(otro)).toEqual(fallo("BANREP_NO_SDMX"));
  });

  it("el emisor, el Test y la dimensión de la observación siguen exigiéndose (sin cambio)", () => {
    expect(tpm({ sender: "FICT" })).toEqual(fallo("BANREP_NO_SDMX"));
    expect(tpm({ test: "true" })).toEqual(fallo("BANREP_NO_SDMX"));
    expect(tpm({ dimension: "AllDimensions" })).toEqual(fallo("BANREP_NO_SDMX"));
    expect(valores(tpm({ test: "0" }))).toEqual(DIARIA);
  });

  it("la agencia ficticia del generador es la del servicio nuevo", () => {
    expect(AGENCIA_FICTICIA).toBe("BANREP.CIE");
  });
});

describe("(c) la clave: MEASURE (antes SUBJECT) y REF_AREA = COL (antes REFERENCE_AREA = CO)", () => {
  it("MEASURE + UNIT_MEASURE + REF_AREA=COL se leen", () => {
    const xml = sdmxFicticio(MENSAJE_TPM);
    expect(xml).toContain('<generic:Value id="MEASURE" value="IRCBRM01" />');
    expect(xml).toContain('<generic:Value id="REF_AREA" value="COL" />');
    expect(valores(tpm())).toEqual(DIARIA);
  });

  it("SUBJECT en vez de MEASURE ya no sirve: BANREP_NO_SDMX (la clave no se puede leer)", () => {
    const conSubject = tpm({ series: [{ ...SERIE_TPM, medida: null, claveExtra: '<generic:Value id="SUBJECT" value="IRCBRM01" />' }] });
    expect(conSubject).toEqual(fallo("BANREP_NO_SDMX"));
  });

  it("SUBJECT además de MEASURE se ignora (otra dimensión más): se lee por MEASURE", () => {
    expect(valores(tpm({ series: [{ ...SERIE_TPM, claveExtra: '<generic:Value id="SUBJECT" value="IRCBRM99" />' }] }))).toEqual(DIARIA);
  });

  it.each([
    ["REFERENCE_AREA = CO (la clave vieja)", { idArea: "REFERENCE_AREA", area: "CO" }],
    ["REFERENCE_AREA = COL (la dimensión vieja con el valor nuevo)", { idArea: "REFERENCE_AREA", area: "COL" }],
    ["REF_AREA = CO (la dimensión nueva con el valor viejo)", { area: "CO" }],
    ["REF_AREA = otro país", { area: "VEN" }],
    ["REF_AREA en minúsculas", { area: "col" }],
  ] as readonly (readonly [string, Partial<SerieFicticia>])[])("%s: BANREP_SERIE_DISTINTA", (_caso, cambio) => {
    expect(tpm({ series: [{ ...SERIE_TPM, ...cambio }] })).toEqual(fallo("BANREP_SERIE_DISTINTA"));
  });

  it("UNIT_MULT distinto de 0 o ausente en la elegida: BANREP_SERIE_DISTINTA; DECIMALS no se exige", () => {
    expect(tpm({ series: [{ ...SERIE_TPM, unitMult: "3" }] })).toEqual(fallo("BANREP_SERIE_DISTINTA"));
    expect(tpm({ series: [{ ...SERIE_TPM, unitMult: null }] })).toEqual(fallo("BANREP_SERIE_DISTINTA"));
    expect(valores(tpm({ series: [{ ...SERIE_TPM, decimales: null }] }))).toEqual(DIARIA);
  });

  it("una serie ajena sin FREQ o sin MEASURE deja el mensaje en BANREP_NO_SDMX (no se sabe cuál es)", () => {
    expect(tpm({ series: [SERIE_TPM, { ...SERIE_TPM_MENSUAL, freq: null }] })).toEqual(fallo("BANREP_NO_SDMX"));
    expect(tpm({ series: [SERIE_TPM, { ...SERIE_TPM_MENSUAL, medida: null }] })).toEqual(fallo("BANREP_NO_SDMX"));
  });
});

describe("(d) FREQ=D al elegir: la mensual (mismo MEASURE y UNIT_MEASURE) nunca entra", () => {
  const mensual = SERIE_TPM_MENSUAL;

  it("la diaria y la mensual juntas (D, M): se lee la diaria, con sus tres días y su conteo", () => {
    const r = tpm({ series: [SERIE_TPM, mensual] });
    expect(valores(r)).toEqual(DIARIA);
    expect(r).toMatchObject({ ok: true, conteos: { observaciones: 3, fueraDelRango: 0, valorInvalido: 0 } });
    expect(JSON.stringify(r)).not.toMatch(/9\.11|9\.22/);
  });

  it("la mensual primero y la diaria después (M, D): igual", () => {
    expect(tpm({ series: [mensual, SERIE_TPM] })).toEqual(tpm({ series: [SERIE_TPM, mensual] }));
    expect(valores(tpm({ series: [mensual, SERIE_TPM] }))).toEqual(DIARIA);
  });

  it("solo la mensual: BANREP_SERIE_AUSENTE (nunca se lee como diaria)", () => {
    expect(tpm({ series: [mensual] })).toEqual(fallo("BANREP_SERIE_AUSENTE"));
  });

  it("dos mensuales con la misma clave tampoco cuentan como repetidas: BANREP_SERIE_AUSENTE", () => {
    expect(tpm({ series: [mensual, mensual] })).toEqual(fallo("BANREP_SERIE_AUSENTE"));
  });

  it("dos diarias con la misma clave: BANREP_SERIE_REPETIDA (con o sin la mensual)", () => {
    expect(tpm({ series: [SERIE_TPM, SERIE_TPM] })).toEqual(fallo("BANREP_SERIE_REPETIDA"));
    expect(tpm({ series: [SERIE_TPM, mensual, SERIE_TPM] })).toEqual(fallo("BANREP_SERIE_REPETIDA"));
  });

  it("una mensual con otro MEASURE o con forma rara (anotaciones) no estorba a la diaria elegida", () => {
    expect(valores(tpm({ series: [SERIE_TPM, { ...mensual, extra: "<generic:Annotations/>" }] }))).toEqual(DIARIA);
    expect(valores(tpm({ series: [{ ...mensual, medida: "IRCBRM02" }, SERIE_TPM] }))).toEqual(DIARIA);
  });

  it("la mensual con UNIT_MULT distinto de 0 o de otra área no cambia nada: no es la elegida", () => {
    expect(valores(tpm({ series: [SERIE_TPM, { ...mensual, unitMult: "3", area: "XX" }] }))).toEqual(DIARIA);
  });

  it("la IBR con las 10 series y una mensual de IRIBRM03/ER: se lee la diaria", () => {
    const mensualIbr: SerieFicticia = { medida: "IRIBRM03", unidad: "ER", freq: "M", decimales: "3", obs: [{ dia: "2027-03", valor: "9.999" }] };
    const r = ibr([mensualIbr, ...seriesIbr()]);
    expect(r.ok && r.valores.map((v) => v.valor)).toEqual(["6.913", "6.917", "12.437"]);
    expect(seriesIbr()).toHaveLength(10);
  });

  it("la guarda ER/NR usa la nominal DIARIA: una nominal mensual no la dispara ni la anula", () => {
    // Solo hay nominal mensual (con un día que cruzaría si se tomara): sin nominal diaria no hay guarda y se lee.
    const sinNominalDiaria = seriesIbr().filter((s) => !(s.medida === "IRIBRM03" && s.unidad === "NR"));
    const nominalMensual: SerieFicticia = { medida: "IRIBRM03", unidad: "NR", freq: "M", decimales: "3", obs: [{ dia: "2027-03-17", valor: "99.000" }] };
    expect(ibr([...sinNominalDiaria, nominalMensual]).ok).toBe(true);
    // Con la nominal diaria que cruza, la guarda sigue funcionando aunque venga además una nominal mensual.
    const cruzada = seriesIbr([{ dia: "2027-03-17", valor: "6.758" }], [{ dia: "2027-03-17", valor: "6.913" }]);
    expect(ibr([...cruzada, nominalMensual])).toEqual(fallo("BANREP_UNIDAD_DUDOSA"));
    // La nominal diaria sola, aunque venga después de una mensual repetida, se compara.
    expect(ibr([nominalMensual, nominalMensual, ...cruzada])).toEqual(fallo("BANREP_UNIDAD_DUDOSA"));
  });
});

describe("(d2) la fecha de la observación es solo AAAA-MM-DD: el formato viejo y el mensual fallan cerrado", () => {
  it("un XML con fechas AAAAMMDD (la forma del SDMX viejo, retirado) falla cerrado: BANREP_OBS_INVALIDA, sin valores", () => {
    const viejo = OBS_TPM.map((o) => ({ ...o, dia: o.dia!.replaceAll("-", "") }));
    const r = tpm({ series: [{ ...SERIE_TPM, obs: viejo }] });
    expect(r).toEqual(fallo("BANREP_OBS_INVALIDA"));
    expect(r).not.toHaveProperty("valores");
  });

  it("una sola observación AAAAMMDD entre fechas buenas tumba toda la lectura (sin lectura parcial)", () => {
    const mezcla = [...OBS_TPM, { dia: "20270320", valor: "7.40" }];
    expect(tpm({ series: [{ ...SERIE_TPM, obs: mezcla }] })).toEqual(fallo("BANREP_OBS_INVALIDA"));
  });

  it("una observación mensual (AAAA-MM) colada en la serie elegida falla igual y nunca entra como diaria", () => {
    const colada = [...OBS_TPM, { dia: "2027-03", valor: "9.22" }];
    const r = tpm({ series: [{ ...SERIE_TPM, obs: colada }] });
    expect(r).toEqual(fallo("BANREP_OBS_INVALIDA"));
    expect(JSON.stringify(r)).not.toContain("9.22");
  });

  it("una serie mensual completa marcada como diaria (FREQ=D con fechas AAAA-MM): BANREP_OBS_INVALIDA", () => {
    expect(tpm({ series: [{ ...SERIE_TPM_MENSUAL, freq: "D" }] })).toEqual(fallo("BANREP_OBS_INVALIDA"));
  });

  it("la misma fecha en el formato nuevo se lee, y las del rango pedido se filtran como siempre", () => {
    const r = tpm();
    expect(r.ok && r.valores.map((v) => v.desde.getTime())).toEqual([dia(17), dia(18), dia(19)].map((d) => d.getTime()));
  });
});

describe("(g) ida y vuelta del CSV canónico: la `fuente` del catálogo no cambia", () => {
  const FUENTE_TPM = "banrep:DF_CBR_DAILY_HIST.IRCBRM01.PA";
  const FUENTE_IBR = "banrep:DF_IBR_DAILY_HIST.IRIBRM03.ER";
  const respondiendo = (m: MensajeFicticio): BuscarHttp => async () => new Response(new Uint8Array(bytesDe(m)), { headers: { "content-type": "application/xml" } });
  const exportar = (serie: typeof TPM, m: MensajeFicticio) =>
    exportarBanrep({ serie, desde: dia(15), hasta: dia(22), hoy: HOY, origen: { tipo: "RED", buscar: respondiendo(m) } });

  it("el CSV de la TPM trae la fuente vieja y el importador la acepta", async () => {
    const r = await exportar(TPM, { ...MENSAJE_TPM, series: [SERIE_TPM, SERIE_TPM_MENSUAL] });
    expect(r.fallo).toBeNull();
    expect(r.csv).toBe(`${ENCABEZADO_CSV_SERIES}\n${DIARIA.map((v, i) => `TPM,2027-03-${17 + i},2027-03-${17 + i},${v},${FUENTE_TPM}`).join("\n")}\n`);
    expect(r.csv).not.toMatch(/banrep:DF_(TPM|IBR)\./);
    const leido = leerCsvSeries(utf8(r.csv!), HOY);
    expect(leido.ok && leido.series.map((s) => [s.codigo, s.fuente, s.valores.length])).toEqual([["TPM", FUENTE_TPM, 3]]);
  });

  it("el CSV de la IBR trae la fuente vieja y el importador la acepta", async () => {
    const r = await exportar(IBR, MENSAJE_IBR);
    expect(r.fallo).toBeNull();
    expect(r.csv).toContain(`IBR_3M_EA,2027-03-22,2027-03-22,12.437,${FUENTE_IBR}\n`);
    expect(r.csv).not.toMatch(/banrep:DF_(TPM|IBR)\./);
    const leido = leerCsvSeries(utf8(r.csv!), HOY);
    expect(leido.ok && leido.series.map((s) => [s.codigo, s.fuente, s.valores.length])).toEqual([["IBR_3M_EA", FUENTE_IBR, 3]]);
  });

  it("la fuente del catálogo es exactamente la vieja y el CSV con el dataflow nuevo como fuente se rechaza (FUENTE_DISTINTA)", () => {
    expect(serieDelCatalogo("TPM")!.fuente).toBe(FUENTE_TPM);
    expect(serieDelCatalogo("IBR_3M_EA")!.fuente).toBe(FUENTE_IBR);
    const nuevo = leerCsvSeries(utf8(`${ENCABEZADO_CSV_SERIES}\nTPM,2027-03-17,2027-03-17,7.31,banrep:DF_TPM.IRCBRM01.PA\n`), HOY);
    expect(nuevo).toMatchObject({ ok: false, codigo: "CSV_INVALIDO", errores: [{ linea: 2, codigo: "FUENTE_DISTINTA" }] });
  });
});
