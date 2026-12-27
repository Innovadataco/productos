/**
 * Generador de mensajes SDMX-ML 2.1 ficticios con la FORMA del SDMX nuevo de BanRep (INV-SPEC-25; nsiws de SUAMECA). Todo
 * es inventado: las cifras (7.31, 6.913…), las fechas (2027 en las pruebas de unidad, con `hoy` inyectado; 2019–2021 en
 * las de CLI), el ID del mensaje y los identificadores de estructura. Solo son públicos los espacios de nombres del estándar,
 * los códigos de las series del catálogo y los nombres de las dimensiones. Forma: raíz SIN espacio de nombres por defecto
 * (lo sin prefijo no tiene espacio de nombres: el `Ref` de la cabecera), cabecera con un ID por mensaje y el dataflow en
 * `Structure/StructureUsage/Ref@id` (agencia en `@agencyID`), claves REF_AREA / FREQ / MEASURE / UNIT_MEASURE + otras
 * dimensiones, atributos UNIT_MULT y DECIMALS y fechas ISO (la mensual, AAAA-MM). Nada se versiona como `.xml` suelto: se
 * arma en código.
 */
import { NS_COMUN, NS_GENERICO, NS_MENSAJE, NS_XML, utf8 } from "../lib/fixtures/sdmx.ficticio";

export { MARCA, utf8 } from "../lib/fixtures/sdmx.ficticio";
export const NS_FOOTER = "http://www.sdmx.org/resources/sdmxml/schemas/v2_1/message/footer";
export const NS_XHTML = "http://www.w3.org/1999/xhtml";
export const NS_XSI = "http://www.w3.org/2001/XMLSchema-instance";
/** La agencia de los dataflows del servicio nuevo (pública: va en la URL). */
export const AGENCIA_FICTICIA = "BANREP.CIE";
export const ID_MENSAJE_FICTICIO = "IREF000461";

export interface ObsFicticia {
  /** AAAA-MM-DD (la mensual, AAAA-MM); null = sin ObsDimension. */
  readonly dia: string | null;
  /** null = sin ObsValue. */
  readonly valor?: string | null;
  /** null = sin OBS_STATUS. Por defecto «A». */
  readonly estado?: string | null;
  /** Lo que se mete tal cual dentro de la Obs (mutaciones). */
  readonly extra?: string;
  /** Values de más dentro de los Attributes de la Obs (mutaciones). */
  readonly atributosExtra?: string;
}

export interface SerieFicticia {
  /** El MEASURE de la clave; null = sin MEASURE. */
  readonly medida: string | null;
  readonly unidad: string | null;
  /** Por defecto «D»; null = sin FREQ. */
  readonly freq?: string | null;
  /** El valor de REF_AREA (por defecto «COL»). */
  readonly area?: string;
  /** El id de la dimensión del área (por defecto «REF_AREA»; las pruebas de la forma vieja usan «REFERENCE_AREA»). */
  readonly idArea?: string;
  /** null = sin UNIT_MULT. Por defecto «0». */
  readonly unitMult?: string | null;
  /** null = sin DECIMALS. Por defecto «2» (la IBR usa «3»). */
  readonly decimales?: string | null;
  readonly obs: readonly ObsFicticia[];
  /** Valores de más en la SeriesKey (mutaciones). */
  readonly claveExtra?: string;
  /** Lo que se mete tal cual dentro de la Series (mutaciones). */
  readonly extra?: string;
}

export type FormaRef = "normal" | "ausente" | "doble" | "con-espacio" | "hijo-extra" | "sin-id" | "sin-agencia" | "otro-nombre";

export interface MensajeFicticio {
  /** El dataflow de `Ref@id` (por defecto «DF_TPM»). */
  readonly dataflow?: string;
  /** `Ref@agencyID` (por defecto BANREP.CIE). */
  readonly agencia?: string;
  /** El texto de `message:ID`: un identificador por mensaje, NO el dataflow. */
  readonly idMensaje?: string;
  /** Cuántos `common:StructureUsage` trae la estructura (por defecto uno). */
  readonly usoEstructura?: "normal" | "ausente" | "doble";
  /** Cómo viene el `Ref` dentro del StructureUsage (por defecto uno, sin espacio de nombres). */
  readonly ref?: FormaRef;
  readonly series: readonly SerieFicticia[];
  readonly test?: string;
  readonly sender?: string;
  readonly dimension?: string;
  /** Hijos de más en la raíz, después del DataSet (Footer, otro DataSet…). */
  readonly despues?: string;
  /** Hijos de más dentro del DataSet. */
  readonly enDataSet?: string;
  /** Sin cabecera, para las mutaciones. */
  readonly sinCabecera?: boolean;
}

const valor = (id: string, v: string) => `<generic:Value id="${id}" value="${v}" />`;

function obs(o: ObsFicticia): string {
  const estado = o.estado === undefined ? "A" : o.estado;
  return [
    "<generic:Obs>",
    o.dia === null ? "" : `<generic:ObsDimension value="${o.dia}" />`,
    o.valor === null || o.valor === undefined ? "" : `<generic:ObsValue value="${o.valor}" />`,
    estado === null && !o.atributosExtra ? "" : `<generic:Attributes>${estado === null ? "" : valor("OBS_STATUS", estado)}${o.atributosExtra ?? ""}</generic:Attributes>`,
    o.extra ?? "",
    "</generic:Obs>",
  ].join("");
}

function serie(s: SerieFicticia): string {
  const unitMult = s.unitMult === undefined ? "0" : s.unitMult;
  const decimales = s.decimales === undefined ? "2" : s.decimales;
  const freq = s.freq === undefined ? "D" : s.freq;
  const clave = [
    valor(s.idArea ?? "REF_AREA", s.area ?? "COL"),
    freq === null ? "" : valor("FREQ", freq),
    s.medida === null ? "" : valor("MEASURE", s.medida),
    s.unidad === null ? "" : valor("UNIT_MEASURE", s.unidad),
    valor("ACTIVITY", "_Z"), valor("ADJUSTMENT", "_Z"), valor("TRANSFORMATION", "_Z"), valor("TIME_HORIZ", "_Z"), valor("METHODOLOGY", "_Z"),
    s.claveExtra ?? "",
  ].join("");
  const atributos = `<generic:Attributes>${unitMult === null ? "" : valor("UNIT_MULT", unitMult)}${decimales === null ? "" : valor("DECIMALS", decimales)}</generic:Attributes>`;
  return `<generic:Series><generic:SeriesKey>${clave}</generic:SeriesKey>${atributos}${s.obs.map(obs).join("")}${s.extra ?? ""}</generic:Series>`;
}

function ref(m: MensajeFicticio, dataflow: string): string {
  const agencia = m.agencia ?? AGENCIA_FICTICIA;
  const atributos = (conId: boolean, conAgencia: boolean) => `${conAgencia ? ` agencyID="${agencia}"` : ""}${conId ? ` id="${dataflow}"` : ""} version="1.0"`;
  switch (m.ref ?? "normal") {
    case "ausente": return "";
    case "doble": return `<Ref${atributos(true, true)}/><Ref${atributos(true, true)}/>`;
    case "con-espacio": return `<Ref xmlns="${NS_COMUN}"${atributos(true, true)}/>`;
    case "hijo-extra": return `<Ref${atributos(true, true)}/><common:Name xml:lang="es">Nombre ficticio</common:Name>`;
    case "sin-id": return `<Ref${atributos(false, true)}/>`;
    case "sin-agencia": return `<Ref${atributos(true, false)}/>`;
    // Un único hijo sin espacio de nombres que NO se llama Ref, con el id y la agencia correctos.
    case "otro-nombre": return `<Foo${atributos(true, true)}/>`;
    default: return `<Ref${atributos(true, true)}/>`;
  }
}

function estructura(m: MensajeFicticio, dataflow: string, structureId: string): string {
  const uso = `<common:StructureUsage>${ref(m, dataflow)}</common:StructureUsage>`;
  const usos = { ausente: "", doble: uso + uso, normal: uso }[m.usoEstructura ?? "normal"];
  return `<message:Structure structureID="${structureId}" dimensionAtObservation="${m.dimension ?? "TIME_PERIOD"}">${usos}</message:Structure>`;
}

function cabecera(m: MensajeFicticio, dataflow: string, structureId: string): string {
  return [
    "<message:Header>",
    `<message:ID>${m.idMensaje ?? ID_MENSAJE_FICTICIO}</message:ID>`,
    `<message:Test>${m.test ?? "false"}</message:Test>`,
    "<message:Prepared>2027-03-19T23:03:29Z</message:Prepared>",
    `<message:Sender id="${m.sender ?? "BANREP"}"><common:Name xml:lang="es">Emisor ficticio</common:Name><message:Contact><message:Name xml:lang="es">Contacto ficticio</message:Name></message:Contact><message:Timezone>+00:00</message:Timezone></message:Sender>`,
    '<message:Receiver id="receptorFicticio"><common:Name xml:lang="en">Receptor ficticio</common:Name></message:Receiver>',
    estructura(m, dataflow, structureId),
    "<message:DataSetAction>Information</message:DataSetAction>",
    "<message:DataSetID>DSD_FICT</message:DataSetID>",
    "<message:Extracted>2027-03-19T23:03:30Z</message:Extracted>",
    "</message:Header>",
  ].join("");
}

/** Un mensaje GenericData ficticio, en una sola línea como los de BanRep. */
export function sdmxFicticio(m: MensajeFicticio): string {
  const dataflow = m.dataflow ?? "DF_TPM";
  const structureId = `FICT_CIE_${dataflow}_1_0`;
  return [
    "<?xml version='1.0' encoding='UTF-8'?>",
    `<message:GenericData xmlns:footer="${NS_FOOTER}" xmlns:generic="${NS_GENERICO}" xmlns:common="${NS_COMUN}" xmlns:message="${NS_MENSAJE}" xmlns:xsi="${NS_XSI}" xmlns:xml="${NS_XML}">`,
    m.sinCabecera ? "" : cabecera(m, dataflow, structureId),
    `<message:DataSet structureRef="${structureId}" action="Information">`,
    m.series.map(serie).join(""),
    m.enDataSet ?? "",
    "</message:DataSet>",
    m.despues ?? "",
    "</message:GenericData>",
  ].join("");
}

export const bytesDe = (m: MensajeFicticio): Uint8Array => utf8(sdmxFicticio(m));

/** TPM ficticia: tres días seguidos de marzo de 2027. */
export const OBS_TPM: readonly ObsFicticia[] = [
  { dia: "2027-03-17", valor: "7.31" },
  { dia: "2027-03-18", valor: "7.29" },
  { dia: "2027-03-19", valor: "13.47" },
];

export const SERIE_TPM: SerieFicticia = { medida: "IRCBRM01", unidad: "PA", obs: OBS_TPM };

/** La TPM mensual (FREQ=M, mismos MEASURE y UNIT_MEASURE), con valores que no se parecen a los de la diaria. */
export const OBS_TPM_MENSUAL: readonly ObsFicticia[] = [
  { dia: "2027-02", valor: "9.11" },
  { dia: "2027-03", valor: "9.22" },
];
export const SERIE_TPM_MENSUAL: SerieFicticia = { medida: "IRCBRM01", unidad: "PA", freq: "M", obs: OBS_TPM_MENSUAL };

/** IBR ficticia: 3 meses efectiva (la del catálogo) y, al lado, la nominal y otros plazos que no se deben tomar. */
export const OBS_IBR_ER: readonly ObsFicticia[] = [
  { dia: "2027-03-17", valor: "6.913" },
  { dia: "2027-03-18", valor: "6.9170" },
  { dia: "2027-03-22", valor: "12.437" },
];
export const OBS_IBR_NR: readonly ObsFicticia[] = [
  { dia: "2027-03-17", valor: "6.758" },
  { dia: "2027-03-18", valor: "6.761" },
  { dia: "2027-03-22", valor: "11.893" },
];

/** Las 10 series del dataflow de la IBR: IRIBRM00, 01, 03, 06 y 12, cada una con ER y NR (todas diarias). */
export function seriesIbr(er: readonly ObsFicticia[] = OBS_IBR_ER, nr: readonly ObsFicticia[] = OBS_IBR_NR): readonly SerieFicticia[] {
  const otro = (medida: string, unidad: string): SerieFicticia => ({ medida, unidad, decimales: "3", obs: [{ dia: "2027-03-17", valor: "4.613" }] });
  return [
    otro("IRIBRM00", "ER"), otro("IRIBRM00", "NR"), otro("IRIBRM01", "ER"), otro("IRIBRM01", "NR"),
    { medida: "IRIBRM03", unidad: "ER", decimales: "3", obs: er }, { medida: "IRIBRM03", unidad: "NR", decimales: "3", obs: nr },
    otro("IRIBRM06", "ER"), otro("IRIBRM06", "NR"), otro("IRIBRM12", "ER"), otro("IRIBRM12", "NR"),
  ];
}

export const MENSAJE_TPM: MensajeFicticio = { dataflow: "DF_TPM", series: [SERIE_TPM] };
export const MENSAJE_IBR: MensajeFicticio = { dataflow: "DF_IBR", series: seriesIbr() };

/** Página de bloqueo ficticia con la forma de las que sirve un antibots: DOCTYPE html y un script. */
export const CAPTCHA_FICTICIO =
  '<!doctype html><html lang="es"><head><title>Verificación ficticia</title><script>var fict_4613 = "FICTMARCA";</script></head><body><p>Resuelva el desafío ficticio.</p></body></html>';
