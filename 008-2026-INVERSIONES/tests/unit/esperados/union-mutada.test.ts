// INV-SPEC-18 · F4 · VERDE · mutación REAL de src/esperados/union.ts (condición de Fábrica Inv). A diferencia de mutantes-union.test.ts (que muta un MODELO de referencia), aquí se
// carga el código REAL, se le aplican mutaciones TEXTUALES programáticas en una copia (un archivo temporal dentro de tests/, que se borra al final; nunca se escribe en src), se
// ejecuta la copia y se comprueba que la BATERÍA de comportamiento (un caso por motivo, el borde de 6 decimales, REVISAR, el vencido estricto, el orden fijo, los estados) la MATA.
// La batería con el union.ts real da cero fallas; con cada mutante da al menos una, y la que se espera. Sin red, sin dejar archivos. Solo datos ficticios.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { D, FICT_B, dia } from "./apoyo";
import {
  CASOS_DE_MOTIVO, CASOS_FELICES_DE_MONTOS, HOY, MOTIVOS_ESPERADOS, RUTA_UNION, decretoBase, decretoUsd, decretos, entradaBordeExacto, entradaCoherente, entradaDe, esperadoConMontos,
  esperadoDe, trmDelPago, unirEntrada, OFICIAL_DEL_PAGO, SIN_RETENCION_ESTIMADA, type EntradaUnion, type ModuloUnion,
} from "./apoyo-union";

const CARPETA = join(dirname(fileURLToPath(import.meta.url)), `mutados-union-tmp-${process.pid}`);
const original = (): string => readFileSync(RUTA_UNION, "utf8");

// ───────────── La batería: lo que el union.ts correcto cumple y cada mutante incumple ─────────────

type Comprobacion = readonly [nombre: string, cumple: (m: ModuloUnion) => boolean];

const unir = (m: ModuloUnion, e: EntradaUnion) => unirEntrada(m, e);
const soloMotivo = (m: ModuloUnion, e: EntradaUnion, motivo: string): boolean => {
  const r = unir(m, e);
  return r.unidos.length === 0 && r.descartados.length === 1 && r.descartados[0] === motivo && r.porRevisar === 0;
};
const vencidoDe = (m: ModuloUnion, pago: Date): boolean | undefined => {
  const d = decretoBase({ fechaPago: pago });
  return unir(m, { esperados: [esperadoDe(d)], decretos: decretos([d]), hoy: HOY }).unidos[0]?.vencido;
};
const descartes = (m: ModuloUnion, cambiosDecreto: Parameters<typeof decretoBase>[0], cambiosEsperado: Parameters<typeof esperadoDe>[1]): readonly string[] =>
  unir(m, { esperados: [esperadoDe(decretoBase(), cambiosEsperado)], decretos: decretos([decretoBase(cambiosDecreto)]), hoy: HOY }).descartados;

const DE_LA_TABLA: readonly Comprobacion[] = CASOS_DE_MOTIVO.map((c): Comprobacion => [`${c.motivo} · ${c.nombre}`, (m) => soloMotivo(m, c.armar(), c.motivo)]);

/** Cada familia de montos con su caso FELIZ: se une, sin descartes. Un mutante que descarta de más (p. ej. «provisional=false exige el mismo día») muere aquí. */
const FELICES: readonly Comprobacion[] = CASOS_FELICES_DE_MONTOS.map((c): Comprobacion => [`FELIZ · ${c.nombre}`, (m) => {
  const r = unir(m, c.armar());
  return r.unidos.length === 1 && r.descartados.length === 0;
}]);

/** El primer código de un par con dos fallas: pesos y TRM malas → PESOS; TRM y retención malas → TRM; fechas y pesos malos → FECHAS; monto y pesos malos → MONTO. */
const descarteDe = (m: ModuloUnion, e: EntradaUnion): string | undefined => unir(m, e).descartados[0];

const OTROS: readonly Comprobacion[] = [
  ["MOTIVOS_DESCARTE: los 15 códigos en su orden", (m) => JSON.stringify(m.MOTIVOS_DESCARTE) === JSON.stringify(MOTIVOS_ESPERADOS)],
  ["coherente: se une, sin descartes ni por revisar", (m) => {
    const r = unir(m, entradaCoherente());
    return r.unidos.length === 1 && r.descartados.length === 0 && r.porRevisar === 0;
  }],
  ["BORDE: el bruto exacto de 6 decimales y más de 20 cifras se une", (m) => {
    const r = unir(m, entradaBordeExacto());
    return r.unidos.length === 1 && r.descartados.length === 0;
  }],
  ["ESCALA: 17,500000 = 17,5 y 1750,00 = 1750 se unen", (m) => {
    const r = unir(m, { esperados: [esperadoDe(decretoBase(), { bruto: D("1750.00") })], decretos: decretos([decretoBase({ valorPorAccion: D("17.500000") })]), hoy: HOY });
    return r.unidos.length === 1 && r.descartados.length === 0;
  }],
  ["DÍA: el mismo día con otra hora (anuncio, ex y pago) se une", (m) => {
    const d = decretoBase();
    const e = esperadoDe(d, { fechaAnuncio: new Date("2028-02-20T15:30:00Z"), fechaDerecho: new Date("2028-03-10T08:00:00Z"), fechaPago: new Date("2028-03-17T23:00:00Z") });
    return unir(m, { esperados: [e], decretos: decretos([d]), hoy: HOY }).unidos.length === 1;
  }],
  ["DECRETO_NO_VIGENTE: un decreto con anulada=true en vigentes (y no en anulados) no se une", (m) => {
    const d = decretoBase({ anulada: true });
    const r = unir(m, { esperados: [esperadoDe(decretoBase())], decretos: decretos([d]), hoy: HOY });
    return r.unidos.length === 0 && r.descartados.length === 1 && r.descartados[0] === "DECRETO_NO_VIGENTE";
  }],
  ["DECRETO_ANULADO: un decreto anulado dentro de vigentes Y en anulados se descarta como anulado y no se pinta", (m) => {
    const d = decretoBase({ anulada: true });
    const r = unir(m, { esperados: [esperadoDe(decretoBase())], decretos: decretos([d], [d]), hoy: HOY });
    return r.unidos.length === 0 && r.descartados.length === 1 && r.descartados[0] === "DECRETO_ANULADO";
  }],
  ["VENCIDO: pago ayer sí, pago hoy no (estricto), pago mañana no", (m) => vencidoDe(m, dia("2028-03-19")) === true && vencidoDe(m, dia("2028-03-20")) === false && vencidoDe(m, dia("2028-03-21")) === false],
  ["VENCIDO: un esperado vencido se une (no es un descarte)", (m) => {
    const d = decretoBase({ fechaPago: dia("2028-03-01") });
    const r = unir(m, { esperados: [esperadoDe(d)], decretos: decretos([d]), hoy: HOY });
    return r.unidos.length === 1 && r.descartados.length === 0;
  }],
  ["ESTADOS: SIN_DERECHO, ANULADO, CONFIRMADO y desconocidos no se unen, ni se descartan, ni cuentan", (m) =>
    ["SIN_DERECHO", "ANULADO", "CONFIRMADO", "DESCONOCIDO", "esperado", ""].every((estado) => {
      const r = unir(m, { esperados: [esperadoDe(decretoBase(), { estado })], decretos: decretos(), hoy: HOY });
      return r.unidos.length === 0 && r.descartados.length === 0 && r.porRevisar === 0;
    })],
  ["ESTADOS: ni con su decreto vigente se pinta un estado distinto de ESPERADO", (m) =>
    ["SIN_DERECHO", "ANULADO", "CONFIRMADO", "REVISAR"].every((estado) => {
      const d = decretoBase();
      const r = unir(m, { esperados: [esperadoDe(d, { estado })], decretos: decretos([d]), hoy: HOY });
      return r.unidos.length === 0 && r.descartados.length === 0;
    })],
  ["REVISAR: dos filas REVISAR cuentan 2 en porRevisar, sin pintarse ni descartarse", (m) => {
    const d = decretoBase();
    const r = unir(m, { esperados: [esperadoDe(d, { estado: "REVISAR" }), esperadoDe(d, { estado: "REVISAR", cuota: 2 })], decretos: decretos(), hoy: HOY });
    return r.porRevisar === 2 && r.unidos.length === 0 && r.descartados.length === 0;
  }],
  ["REVISAR: se cuenta sola, sin mezclarse con SIN_DERECHO, ANULADO, CONFIRMADO ni ESPERADO", (m) => {
    const d = decretoBase();
    const estados = ["REVISAR", "SIN_DERECHO", "ANULADO", "CONFIRMADO"].map((estado) => esperadoDe(d, { estado }));
    const r = unir(m, { esperados: [...estados, esperadoDe(d)], decretos: decretos(), hoy: HOY });
    return r.porRevisar === 1 && r.unidos.length === 0 && r.descartados.length === 1 && r.descartados[0] === "DECRETO_NO_VIGENTE";
  }],
  ["ORDEN: el decreto gana a la clave; la clave, a la especie", (m) =>
    unir(m, { esperados: [esperadoDe(decretoBase(), { clave: "x" })], decretos: decretos(), hoy: HOY }).descartados[0] === "DECRETO_NO_VIGENTE" &&
    unir(m, { esperados: [esperadoDe(decretoBase(), { clave: "x" })], decretos: decretos([decretoBase({ instrumentoId: FICT_B })]), hoy: HOY }).descartados[0] === "CLAVE_DISTINTA"],
  ["ORDEN: especie gana a cuota; cuota, a valor; valor, a fechas; fechas, a monto", (m) =>
    descartes(m, { instrumentoId: FICT_B, cuota: 2 }, {})[0] === "ESPECIE_DISTINTA" &&
    descartes(m, { cuota: 2, valorPorAccion: D("17.6") }, {})[0] === "CUOTA_DISTINTA" &&
    descartes(m, { valorPorAccion: D("17.6"), fechaPago: dia("2028-03-18") }, {})[0] === "VALOR_DISTINTO" &&
    descartes(m, { fechaPago: dia("2028-03-18") }, { bruto: D("1751") })[0] === "FECHAS_DISTINTAS"],
  ["ORDEN: monto gana a pesos; fechas ganan a pesos; pesos gana a TRM; TRM gana a retención", (m) => {
    const usd = decretoUsd();
    const pesosYMonto = entradaDe(decretoBase(), esperadoConMontos(decretoBase(), null, SIN_RETENCION_ESTIMADA, { bruto: D("1751"), brutoCop: D("1.00"), netoCop: D("1.00") }));
    const pesosYFechas = { ...entradaDe(decretoBase(), esperadoConMontos(decretoBase(), null, SIN_RETENCION_ESTIMADA, { brutoCop: D("1.00"), netoCop: D("1.00") })), decretos: decretos([decretoBase({ fechaPago: dia("2028-03-18") })]) };
    const pesosYTrm = entradaDe(usd, esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA, { trmValor: D("4321.5") }), OFICIAL_DEL_PAGO);
    const trmYRetencion = entradaDe(usd, esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA, { retencionTasa: D("0.08") }), new Map());
    return descarteDe(m, pesosYMonto) === "MONTO_INCOHERENTE" && descarteDe(m, pesosYFechas) === "FECHAS_DISTINTAS" && descarteDe(m, pesosYTrm) === "PESOS_INCOHERENTE" &&
      descarteDe(m, trmYRetencion) === "TRM_INCOHERENTE";
  }],
  ["ORDEN: tipo gana a cuota y anuncio a versión (cada par, en su orden)", (m) =>
    descartes(m, { tipo: "EXTRAORDINARIO", cuota: 2 }, {})[0] === "TIPO_DISTINTO" && descartes(m, { fechaAnuncio: dia("2028-02-21"), version: 2 }, {})[0] === "ANUNCIO_DISTINTO" &&
    descartes(m, { version: 2, moneda: "USD" }, {})[0] === "VERSION_DISTINTA" && descartes(m, { moneda: "USD", valorPorAccion: D("17.6") }, {})[0] === "MONEDA_DISTINTA"],
  ["SALIDA: conserva el orden de la entrada y reporta cada descarte", (m) => {
    const d1 = decretoBase({ id: "fict-decreto-z", cuota: 3 });
    const d2 = decretoBase({ id: "fict-decreto-m", cuota: 1 });
    const entrada = [esperadoDe(d1), esperadoDe(d2, { clave: "x" }), esperadoDe(d2), esperadoDe(d1, { clave: "y" })];
    const r = m.unirConDecreto(entrada, decretos([d1, d2]), HOY);
    return r.unidos.map((u) => u.decreto.id).join() === "fict-decreto-z,fict-decreto-m" && r.descartados.join() === "CLAVE_DISTINTA,CLAVE_DISTINTA";
  }],
  ["PUREZA: con todo congelado no lanza y no muta la entrada", (m) => {
    const d = decretoBase();
    const esperados = Object.freeze([Object.freeze(esperadoDe(d)), Object.freeze(esperadoDe(d, { clave: "x" }))]);
    const dec = Object.freeze({ vigentes: Object.freeze([Object.freeze(d)]), anulados: Object.freeze([]) });
    return m.unirConDecreto(esperados, dec, HOY).unidos.length === 1 && esperados.length === 2 && dec.vigentes.length === 1;
  }],
];

const BATERIA: readonly Comprobacion[] = [...DE_LA_TABLA, ...FELICES, ...OTROS];

/** Los nombres de las comprobaciones que el módulo NO cumple (una que lanza cuenta como no cumplida). */
function fallas(m: ModuloUnion): string[] {
  return BATERIA.filter(([, cumple]) => {
    try {
      return !cumple(m);
    } catch {
      return true;
    }
  }).map(([nombre]) => nombre);
}

// ───────────── Las mutaciones (sobre el texto real de union.ts) ─────────────

interface Mutante {
  readonly nombre: string;
  readonly aplicar: (texto: string) => string;
  /** Un fragmento del nombre de la comprobación que debe matarlo (no basta con que falle cualquiera). */
  readonly mata: string;
}

/** Cambia UNA ocurrencia exacta de `desde` por `hacia`; si `desde` no está exactamente una vez, el mutante no es válido (el código real cambió) y la prueba lo dice. */
const cambiar = (desde: string, hacia: string) => (texto: string): string => {
  const partes = texto.split(desde);
  if (partes.length !== 2) throw new Error(`mutación inválida: «${desde}» aparece ${partes.length - 1} veces en union.ts (debe ser una)`);
  return partes.join(hacia);
};
const quitarRegla = (motivo: string, predicado: string): Mutante => ({ nombre: `quitar la regla ${motivo}`, aplicar: cambiar(predicado, "true"), mata: motivo });

const MUTANTES: readonly Mutante[] = [
  { nombre: "el decreto ya reemplazado cuenta como vigente", aplicar: cambiar("d.reemplazadoEn === null && !d.anulada", "!d.anulada"), mata: "reemplazadoEn" },
  { nombre: "el decreto anulado cuenta como vigente", aplicar: cambiar("d.reemplazadoEn === null && !d.anulada", "d.reemplazadoEn === null"), mata: "anulada=true en vigentes" },
  { nombre: "el anulado ya reemplazado sigue siendo un anulado vigente", aplicar: cambiar("decretos.anulados.filter((d) => d.reemplazadoEn === null)", "decretos.anulados"), mata: "anulado que ya fue reemplazado" },
  { nombre: "un anulado se informa como no vigente", aplicar: cambiar('decretos.anulados.has(e.decretoId) ? "DECRETO_ANULADO" : "DECRETO_NO_VIGENTE"', '"DECRETO_NO_VIGENTE"'), mata: "DECRETO_ANULADO" },
  { nombre: "un decreto no encontrado se informa como anulado", aplicar: cambiar('decretos.anulados.has(e.decretoId) ? "DECRETO_ANULADO" : "DECRETO_NO_VIGENTE"', '"DECRETO_ANULADO"'), mata: "DECRETO_NO_VIGENTE" },
  { nombre: "el decreto se busca por la clave y no por su id", aplicar: cambiar("decretos.vigentes.get(e.decretoId)", "decretos.vigentes.get(e.clave)"), mata: "coherente" },
  quitarRegla("CLAVE_DISTINTA", "e.clave === claveDeEsperado(e)"),
  quitarRegla("ESPECIE_DISTINTA", "d.instrumentoId === e.instrumentoId"),
  quitarRegla("TIPO_DISTINTO", "d.tipo === e.tipoDividendo"),
  quitarRegla("CUOTA_DISTINTA", "d.cuota === e.cuota"),
  quitarRegla("ANUNCIO_DISTINTO", "mismoDia(d.fechaAnuncio, e.fechaAnuncio)"),
  quitarRegla("VERSION_DISTINTA", "d.version === e.decretoVersion"),
  quitarRegla("MONEDA_DISTINTA", "d.moneda === e.monedaDecreto"),
  quitarRegla("VALOR_DISTINTO", "d.valorPorAccion.eq(e.valorPorAccion)"),
  { nombre: "quitar la fecha ex de FECHAS_DISTINTAS", aplicar: cambiar("mismoDia(d.fechaEx, e.fechaDerecho) && ", ""), mata: "fecha ex" },
  { nombre: "quitar la fecha de pago de FECHAS_DISTINTAS", aplicar: cambiar("mismoDia(d.fechaPago, e.fechaPago)", "true"), mata: "fecha de pago" },
  { nombre: "quitar la regla MONTO_INCOHERENTE", aplicar: cambiar('["MONTO_INCOHERENTE", montoCoherente]', '["MONTO_INCOHERENTE", () => true]'), mata: "MONTO_INCOHERENTE" },
  // ALTO-1: las tres reglas de montos. El texto de cada entrada de REGLAS es parte del contrato (ver el informe del rojo): ["CÓDIGO", funcionCoherente].
  { nombre: "quitar la regla PESOS_INCOHERENTE", aplicar: cambiar('["PESOS_INCOHERENTE", pesosCoherentes]', '["PESOS_INCOHERENTE", () => true]'), mata: "PESOS_INCOHERENTE" },
  { nombre: "quitar la regla TRM_INCOHERENTE", aplicar: cambiar('["TRM_INCOHERENTE", trmCoherente]', '["TRM_INCOHERENTE", () => true]'), mata: "TRM_INCOHERENTE" },
  { nombre: "quitar la regla RETENCION_INCOHERENTE", aplicar: cambiar('["RETENCION_INCOHERENTE", retencionCoherente]', '["RETENCION_INCOHERENTE", () => true]'), mata: "RETENCION_INCOHERENTE" },
  {
    nombre: "el orden: la TRM se evalúa antes que los pesos",
    aplicar: cambiar('  ["PESOS_INCOHERENTE", pesosCoherentes],\n  ["TRM_INCOHERENTE", trmCoherente],\n', '  ["TRM_INCOHERENTE", trmCoherente],\n  ["PESOS_INCOHERENTE", pesosCoherentes],\n'),
    mata: "ORDEN",
  },
  {
    nombre: "el orden: la retención se evalúa antes que la TRM",
    aplicar: cambiar('  ["TRM_INCOHERENTE", trmCoherente],\n  ["RETENCION_INCOHERENTE", retencionCoherente],\n', '  ["RETENCION_INCOHERENTE", retencionCoherente],\n  ["TRM_INCOHERENTE", trmCoherente],\n'),
    mata: "ORDEN",
  },
  {
    nombre: "el orden: los pesos se evalúan antes que el monto",
    aplicar: cambiar('  ["MONTO_INCOHERENTE", montoCoherente],\n  ["PESOS_INCOHERENTE", pesosCoherentes],\n', '  ["PESOS_INCOHERENTE", pesosCoherentes],\n  ["MONTO_INCOHERENTE", montoCoherente],\n'),
    mata: "ORDEN",
  },
  { nombre: "los códigos de montos pierden su orden en la lista", aplicar: cambiar('"TRM_INCOHERENTE", "RETENCION_INCOHERENTE"', '"RETENCION_INCOHERENTE", "TRM_INCOHERENTE"'), mata: "MOTIVOS_DESCARTE" },
  { nombre: "el monto se compara a centavos (.toDecimalPlaces(2))", aplicar: cambiar("return e.bruto.eq(exacto);", "return e.bruto.toDecimalPlaces(2).eq(exacto.toDecimalPlaces(2));"), mata: "borde de 6 decimales" },
  { nombre: "el monto se compara por Number", aplicar: cambiar("return e.bruto.eq(exacto);", "return Number(e.bruto.toFixed()) === Number(exacto.toFixed());"), mata: "borde de 6 decimales" },
  { nombre: "el monto acepta un bruto menor o igual (lte)", aplicar: cambiar("return e.bruto.eq(exacto);", "return e.bruto.lte(exacto);"), mata: "borde de 6 decimales" },
  { nombre: "el monto acepta un bruto mayor o igual (gte)", aplicar: cambiar("return e.bruto.eq(exacto);", "return e.bruto.gte(exacto);"), mata: "borde de 6 decimales" },
  { nombre: "el bruto nulo se da por coherente", aplicar: cambiar("if (e.bruto === null) return false;", "if (e.bruto === null) return true;"), mata: "bruto nulo" },
  { nombre: "el bruto nulo lanza en vez de descartarse", aplicar: cambiar("if (e.bruto === null) return false;", ""), mata: "bruto nulo" },
  { nombre: "el monto usa una cantidad fija y no la del esperado", aplicar: cambiar("deCantidad(e.cantidad)", "deCantidad(100n)"), mata: "cantidad cambiada" },
  { nombre: "el valor se compara por identidad y no por valor", aplicar: cambiar("d.valorPorAccion.eq(e.valorPorAccion)", "d.valorPorAccion === e.valorPorAccion"), mata: "ESCALA" },
  { nombre: "el día se compara con la hora (getTime)", aplicar: cambiar("diaIso(a) === diaIso(b)", "a.getTime() === b.getTime()"), mata: "DÍA" },
  { nombre: "vencido con «<=» (el día de pago ya vence)", aplicar: cambiar("diaIso(e.fechaPago) < diaIso(hoy)", "diaIso(e.fechaPago) <= diaIso(hoy)"), mata: "VENCIDO" },
  { nombre: "vencido con «>» (al revés)", aplicar: cambiar("diaIso(e.fechaPago) < diaIso(hoy)", "diaIso(e.fechaPago) > diaIso(hoy)"), mata: "VENCIDO" },
  { nombre: "nunca vencido", aplicar: cambiar("diaIso(e.fechaPago) < diaIso(hoy)", "false"), mata: "VENCIDO" },
  { nombre: "se evalúan también los estados distintos de ESPERADO", aplicar: cambiar('x.estado === "ESPERADO"', 'x.estado !== "REVISAR"'), mata: "ESTADOS" },
  { nombre: "REVISAR no se cuenta", aplicar: cambiar('x.estado === "REVISAR"', 'x.estado === "NUNCA"'), mata: "REVISAR" },
  { nombre: "porRevisar cuenta todo lo que no es ESPERADO", aplicar: cambiar('x.estado === "REVISAR"', 'x.estado !== "ESPERADO"'), mata: "REVISAR" },
  {
    nombre: "el orden: la especie se evalúa antes que la clave",
    aplicar: (t) => cambiar('  ["CLAVE_DISTINTA", (e) => e.clave === claveDeEsperado(e)],\n  ["ESPECIE_DISTINTA", (e, d) => d.instrumentoId === e.instrumentoId],\n',
      '  ["ESPECIE_DISTINTA", (e, d) => d.instrumentoId === e.instrumentoId],\n  ["CLAVE_DISTINTA", (e) => e.clave === claveDeEsperado(e)],\n')(t),
    mata: "ORDEN",
  },
  {
    nombre: "el orden: el monto se evalúa antes que las fechas",
    aplicar: (t) => cambiar('  ["FECHAS_DISTINTAS", (e, d) => mismoDia(d.fechaEx, e.fechaDerecho) && mismoDia(d.fechaPago, e.fechaPago)],\n  ["MONTO_INCOHERENTE", montoCoherente],\n',
      '  ["MONTO_INCOHERENTE", montoCoherente],\n  ["FECHAS_DISTINTAS", (e, d) => mismoDia(d.fechaEx, e.fechaDerecho) && mismoDia(d.fechaPago, e.fechaPago)],\n')(t),
    mata: "ORDEN",
  },
  { nombre: "la lista de motivos pierde su orden", aplicar: cambiar('"TIPO_DISTINTO", "CUOTA_DISTINTA"', '"CUOTA_DISTINTA", "TIPO_DISTINTO"'), mata: "MOTIVOS_DESCARTE" },
  { nombre: "el descarte no se reporta", aplicar: cambiar('if ("motivo" in r) descartados.push(r.motivo);', 'if ("motivo" in r) void r;'), mata: "·" },
  { nombre: "la salida se invierte", aplicar: cambiar("return { unidos, descartados, porRevisar };", "return { unidos: [...unidos].reverse(), descartados, porRevisar };"), mata: "SALIDA" },
];

// ───────────── La carga de la copia mutada ─────────────

let contador = 0;
/** Escribe el texto mutado en la carpeta temporal (con los imports relativos pasados al alias `@/`) y lo carga como módulo. */
async function cargarCopia(texto: string): Promise<ModuloUnion> {
  contador += 1;
  const ruta = join(CARPETA, `union-mutada-${contador}.ts`);
  writeFileSync(ruta, texto.replaceAll('from "./', 'from "@/esperados/'), "utf8");
  return (await import(/* @vite-ignore */ ruta)) as ModuloUnion;
}

beforeAll(() => {
  mkdirSync(CARPETA, { recursive: true });
});
afterAll(() => {
  rmSync(CARPETA, { recursive: true, force: true });
  if (existsSync(CARPETA)) throw new Error("la carpeta temporal de los mutantes no se pudo borrar");
});

describe("la batería de comportamiento con el union.ts REAL", () => {
  it("existe el archivo y la batería cubre un caso por cada uno de los 12 motivos, el borde de 6 decimales, REVISAR y el vencido estricto", () => {
    expect(existsSync(RUTA_UNION)).toBe(true);
    const nombres = BATERIA.map(([n]) => n);
    for (const motivo of MOTIVOS_ESPERADOS) expect(nombres.some((n) => n.startsWith(`${motivo} ·`)), motivo).toBe(true);
    for (const parte of ["borde de 6 decimales", "REVISAR", "VENCIDO"]) expect(nombres.some((n) => n.includes(parte)), parte).toBe(true);
  });

  it("la copia SIN mutar (misma carga, mismo reescrito de imports) cumple toda la batería: cero fallas", async () => {
    expect(fallas(await cargarCopia(original()))).toEqual([]);
  });

  it("el módulo real, cargado directo, también cumple toda la batería", async () => {
    expect(fallas((await import("@/esperados/union")) as unknown as ModuloUnion)).toEqual([]);
  });
});

describe("cada mutante del código real muere: la batería lo detecta (y con la comprobación que debe)", () => {
  it("hay al menos 12 mutantes, con nombres distintos", () => {
    expect(MUTANTES.length).toBeGreaterThanOrEqual(12);
    expect(new Set(MUTANTES.map((m) => m.nombre)).size).toBe(MUTANTES.length);
  });

  it.each(MUTANTES.map((m) => [m.nombre, m] as const))("%s", async (_nombre, mutante) => {
    const texto = original();
    const mutado = mutante.aplicar(texto);
    expect(mutado, "la mutación debe cambiar el código").not.toBe(texto);
    const copia = await cargarCopia(mutado);
    const muertas = fallas(copia);
    expect(muertas.length, "el mutante sobrevivió: ninguna comprobación lo detecta").toBeGreaterThan(0);
    expect(muertas.some((n) => n.includes(mutante.mata)), `lo detectó ${JSON.stringify(muertas.slice(0, 3))}, no la comprobación de «${mutante.mata}»`).toBe(true);
  });
});
