/**
 * `exportar-historia` (E2b-Y, vía B): en el Mac, con red, pide a Yahoo la serie diaria de cada especie de una lista de a lo
 * sumo 40 nemotécnicos (`<NEMO>.CL`, `period1/period2`, `interval=1d`, `events=split`) y arma el CSV de cierres de siempre
 * (`csv-cierres.ts`) que `importar-historia` carga en el migrador. Sin base de datos.
 * - Un pedido por especie (con `period1` en 2000-01-01; lo anterior a --desde solo se cuenta, por stderr), en serie, con pausa fija de 10 s y la política de reintentos y cortes de `politica.ts`.
 * - Después de un corte (429 seguido o el tercero de la corrida, 401, 403, 999, tope diario o contador que no escribe) no se
 *   pide nada más: el CSV trae las especies completas y la salida es 7. El corte deja `AAAA-MM-DD CORTE` en el contador, y con
 *   esa marca el exportador sale con 7 sin pedir nada todo ese día.
 * - Una especie con fallo (granularidad, split, moneda, formato, volumen, HTTP) queda fuera entera y se informa por su
 *   línea de la lista (salida 3).
 * - Nunca deja en el CSV una barra que aún no es definitiva (hoy antes de la hora, fin de semana de hoy o futura); los
 *   festivos y los días sin negociación los decide `guardarHistoria` con calendario_bvc.
 * Por stderr salen solo conteos, códigos y números de línea; nunca nemotécnicos ni precios.
 */
import { ErrorArgumentosCarga, exigirRango, fechaDeOpcion, leerOpciones, opcionRequerida, type Entorno } from "../../cli/opciones";
import { escribirCsvCierres, volumenExportable, type ResultadoEscritura } from "../csv-cierres";
import { SIN_FESTIVOS, type FalloExportacion, type ResultadoExportacion } from "../exportar";
import { barraDefinitiva } from "../horario";
import type { NemoDeLista } from "../lista-nemos";
import { type Buscar, type Cierre, type ResultadoYahoo } from "../yahoo";
import { MAX_ESPECIES_CORRIDA, PAUSA_FIJA_MS, SALIDA_CORTE, pedirConPolitica, type ContadorDia } from "./politica";
import { obtenerHistoria } from "./yahoo-historia";

export { ErrorArgumentosCarga };

/** El calendario de la BVC y el formato del CSV no cubren antes de 2022 (plan §2, fase 1). */
export const DESDE_MINIMO_HISTORIA = new Date(Date.UTC(2022, 0, 1));
/** Rango máximo de una descarga: de 2022 a 2027 y un poco más; el tope de filas del CSV (60 000) manda de verdad. */
export const MAX_DIAS_HISTORIA = 2200;

export const USO_EXPORTAR_HISTORIA = [
  "Uso: ./node_modules/.bin/tsx scripts/exportar-historia.ts --nemos <lista.txt> --desde AAAA-MM-DD [--hasta AAAA-MM-DD] --contador <archivo> > <historia.csv.parcial>",
  "  Pide a Yahoo la serie diaria (<NEMO>.CL) de hasta 40 especies de la lista y escribe el CSV de cierres por stdout.",
  "  --desde no puede ser anterior a 2022-01-01; --hasta por defecto: hoy. Una pausa fija de 10 s entre pedidos.",
  "  Cada pedido arranca en 2000-01-01; el CSV sale solo desde --desde y lo anterior se cuenta por stderr (línea de la lista y cantidad).",
  "  --contador <archivo> (obligatorio): tope diario de 160 pedidos y marca de corte del día, en ese archivo (600; si no se puede leer o escribir, no se pide nada).",
  "  La salida y la lista tienen que ser archivos propios sin permisos para grupo ni otros (o la salida, un tubo); nunca una terminal.",
  "  Después de un corte (429 seguido, 401, 403, 999 o el tope diario) no pide más y deja la marca en el contador: ese día no se repite.",
  "  Salida: 0 bien · 3 alguna especie quedó fuera · 7 corte · 2 uso o lista ilegible · 1 lista inválida, sin cierres o error.",
].join("\n");

export interface ArgumentosHistoria {
  readonly nemos: string;
  readonly desde: Date;
  readonly hasta: Date;
  /** Ruta del contador del tope diario y de la marca de corte (obligatoria). */
  readonly contador: string;
}

/** `hoy` es la fecha de negocio en Colombia: tope y valor por defecto de --hasta. */
export function leerArgumentosHistoria(argv: readonly string[], entorno: Entorno, hoy: Date): ArgumentosHistoria {
  const valores = leerOpciones(argv, { "--nemos": "una ruta", "--desde": "una fecha AAAA-MM-DD", "--hasta": "una fecha AAAA-MM-DD", "--contador": "una ruta" }, entorno);
  const nemos = opcionRequerida(valores, "--nemos", "lista.txt");
  const desde = fechaDeOpcion(opcionRequerida(valores, "--desde", "AAAA-MM-DD"), "--desde")!;
  const hasta = fechaDeOpcion(valores.get("--hasta"), "--hasta") ?? hoy;
  if (desde < DESDE_MINIMO_HISTORIA) throw new ErrorArgumentosCarga("--desde no puede ser anterior a 2022-01-01 (el calendario de la BVC no cubre antes).");
  exigirRango(desde, hasta, hoy, MAX_DIAS_HISTORIA);
  const contador = opcionRequerida(valores, "--contador", "contador");
  return { nemos, desde, hasta, contador };
}

export type ValidacionSalida = { readonly ok: true } | { readonly ok: false; readonly codigo: "SALIDA_TERMINAL" };

/** El CSV dice qué especies hay: nunca a la pantalla. */
export function validarSalida(esTerminal: boolean | undefined): ValidacionSalida {
  return esTerminal === true ? { ok: false, codigo: "SALIDA_TERMINAL" } : { ok: true };
}

export const MENSAJE_SALIDA_TERMINAL =
  "❌ SALIDA_TERMINAL · el CSV va a un archivo de la carpeta 700 de la corrida (> …), nunca a la carpeta privada del dueño ni a la pantalla.";

/** Lo que se mira de un descriptor (`fstat`): su tipo, su modo y su dueño. */
export interface DatosArchivo {
  isFile(): boolean;
  isFIFO(): boolean;
  isSocket(): boolean;
  readonly mode: number;
  readonly uid: number;
}

export type ValidacionArchivo = { readonly ok: true } | { readonly ok: false; readonly codigo: "ARCHIVO_NO_REGULAR" | "ARCHIVO_NO_PRIVADO" };

const SIN_GRUPO_NI_OTROS = 0o077;

/**
 * La salida o la lista deben ser un archivo regular, del mismo dueño y con modo & 077 = 0. La salida (`permiteTubo`) puede ser
 * también un tubo (o el socket con que Node conecta el stdout de un hijo): no guarda nada en disco. Nunca se nombra la ruta.
 */
export function validarArchivoPrivado(s: DatosArchivo, uid: number | undefined, permiteTubo: boolean): ValidacionArchivo {
  if (permiteTubo && (s.isFIFO() || s.isSocket())) return { ok: true };
  if (!s.isFile()) return { ok: false, codigo: "ARCHIVO_NO_REGULAR" };
  if (uid === undefined || s.uid !== uid || (s.mode & SIN_GRUPO_NI_OTROS) !== 0) return { ok: false, codigo: "ARCHIVO_NO_PRIVADO" };
  return { ok: true };
}

export interface OpcionesHistoria {
  readonly lista: readonly NemoDeLista[];
  readonly desde: Date;
  readonly hasta: Date;
  readonly ahora: Date;
  readonly buscar: Buscar;
  readonly esperar?: (ms: number) => Promise<void>;
  /** Obligatorio: cuenta los pedidos, fija el tope diario y guarda la marca de corte. */
  readonly contador: ContadorDia;
}

export interface ResultadoHistoria extends ResultadoExportacion {
  /** Pedidos reales a Yahoo (con reintentos). */
  readonly pedidos: number;
  /** El código que cortó la corrida (bloqueo o tope diario), o null. */
  readonly corte: string | null;
  /** Especies que no se pidieron o no se terminaron por el corte. */
  readonly sinPedir: number;
  /** Código si la lista se rechazó antes de pedir nada (DEMASIADAS_ESPECIES). */
  readonly rechazo: string | null;
  /** --desde (AAAA-MM-DD): lo anterior solo se cuenta, no entra al CSV. */
  readonly desdeDia: string;
  /** Por especie pedida con éxito (línea de la lista): cuántos cierres hay anteriores a --desde y el año del primero. */
  readonly anteriores: readonly AnteriorDeEspecie[];
}

export interface AnteriorDeEspecie {
  readonly linea: number;
  readonly cantidad: number;
  readonly primerAnio: number | null;
}

const dormir = (ms: number) => new Promise<void>((listo) => setTimeout(listo, ms));

type Exportable =
  | { readonly ok: true; readonly cierres: readonly Cierre[]; readonly descartadas: number; readonly anteriores: number; readonly primerAnio: number | null }
  | { readonly ok: false; readonly codigo: string };

/** Los cierres exportables de lo que respondió Yahoo, o el código por el que la especie queda fuera. Lo anterior a --desde solo se cuenta. */
function exportables(r: ResultadoYahoo, o: OpcionesHistoria): Exportable {
  if (!r.ok) return r;
  const anteriores = r.cierres.filter((c) => c.fecha < o.desde);
  const delRango = r.cierres.filter((c) => c.fecha >= o.desde);
  if (!delRango.every((c) => volumenExportable(c.volumen))) return { ok: false, codigo: "VOLUMEN_NO_ENTERO" };
  const cierres = delRango.filter((c) => c.fecha <= o.hasta && barraDefinitiva(c.fecha, o.ahora, SIN_FESTIVOS));
  const primero = anteriores.reduce<Date | null>((p, c) => (p === null || c.fecha < p ? c.fecha : p), null);
  return { ok: true, cierres, descartadas: delRango.length - cierres.length, anteriores: anteriores.length, primerAnio: primero?.getUTCFullYear() ?? null };
}

const diaDe = (d: Date): string => d.toISOString().slice(0, 10);

const VACIO: Omit<ResultadoHistoria, "especies" | "desdeDia"> = {
  csv: null, conCierres: 0, filas: 0, descartadas: 0, fallidas: [], codigoCsv: null, pedidos: 0, corte: null, sinPedir: 0, rechazo: null, anteriores: [],
};

interface Estado {
  readonly especies: readonly { readonly nemotecnico: string; readonly cierres: readonly Cierre[] }[];
  readonly fallidas: readonly FalloExportacion[];
  readonly descartadas: number;
  readonly anteriores: readonly AnteriorDeEspecie[];
  readonly pedidos: number;
  readonly procesadas: number;
  readonly n429: number;
  readonly corte: string | null;
}

/** Pide una especie con la política; cada pedido real se cuenta (en el contador del día, si hay) antes de enviarse. */
async function pedirEspecie(nemotecnico: string, o: OpcionesHistoria, esperar: (ms: number) => Promise<void>, previos429: number) {
  let reales = 0;
  const pedir = async (): Promise<ResultadoYahoo> => {
    if (!o.contador.puedePedir()) return { ok: false, codigo: "TOPE_DIARIO" };
    try {
      o.contador.registrar();
    } catch {
      return { ok: false, codigo: "CONTADOR_ERROR" };
    }
    reales += 1;
    return obtenerHistoria(`${nemotecnico}.CL`, o.desde, o.hasta, o.buscar);
  };
  const intento = await pedirConPolitica(pedir, esperar, previos429);
  return { ...intento, reales };
}

/** Suma al estado lo que pasó con una especie (sin mutarlo). */
function conEspecie(e: Estado, nemo: NemoDeLista, r: Awaited<ReturnType<typeof pedirEspecie>>, o: OpcionesHistoria): Estado {
  const base = { ...e, pedidos: e.pedidos + r.reales, n429: e.n429 + r.n429 };
  if (r.corte !== null) return { ...base, corte: r.corte };
  const x = exportables(r.resultado, o);
  if (!x.ok) return { ...base, procesadas: e.procesadas + 1, fallidas: [...e.fallidas, { linea: nemo.linea, codigo: x.codigo }] };
  const especies = x.cierres.length > 0 ? [...e.especies, { nemotecnico: nemo.nemotecnico, cierres: x.cierres }] : e.especies;
  const anteriores = [...e.anteriores, { linea: nemo.linea, cantidad: x.anteriores, primerAnio: x.primerAnio }];
  return { ...base, procesadas: e.procesadas + 1, especies, descartadas: e.descartadas + x.descartadas, anteriores };
}

/** Antes de pedir: ¿ya hay corte del día en el contador o se gastó el tope? */
function corteDelContador(o: OpcionesHistoria): string | null {
  if (o.contador.corteHoy) return "CORTE_DEL_DIA";
  return o.contador.puedePedir() ? null : "TOPE_DIARIO";
}

/** Deja la marca de corte del día (salvo si el contador mismo falló o ya la tenía). Si no se puede escribir, el corte sigue siéndolo. */
function dejarMarcaDeCorte(o: OpcionesHistoria, corte: string | null): void {
  if (corte === null || corte === "CONTADOR_ERROR" || corte === "CORTE_DEL_DIA") return;
  try {
    o.contador.cortar();
  } catch {
    // sin marca no se pide más en esta corrida; el procedimiento prohíbe repetir tras la salida 7
  }
}

export async function exportarHistoria(o: OpcionesHistoria): Promise<ResultadoHistoria> {
  if (o.lista.length > MAX_ESPECIES_CORRIDA) return { ...VACIO, especies: o.lista.length, sinPedir: o.lista.length, rechazo: "DEMASIADAS_ESPECIES", desdeDia: diaDe(o.desde) };
  const esperar = o.esperar ?? dormir;
  let e: Estado = { especies: [], fallidas: [], descartadas: 0, anteriores: [], pedidos: 0, procesadas: 0, n429: 0, corte: null };
  for (const [i, nemo] of o.lista.entries()) {
    const previo = corteDelContador(o);
    if (previo !== null) {
      e = { ...e, corte: previo };
      break;
    }
    if (i > 0) await esperar(PAUSA_FIJA_MS);
    e = conEspecie(e, nemo, await pedirEspecie(nemo.nemotecnico, o, esperar, e.n429), o);
    if (e.corte !== null) break;
  }
  dejarMarcaDeCorte(o, e.corte);
  const escrito: ResultadoEscritura = escribirCsvCierres(e.especies);
  return {
    csv: escrito.ok ? escrito.texto : null, especies: o.lista.length, conCierres: e.especies.length, filas: e.especies.reduce((n, s) => n + s.cierres.length, 0),
    descartadas: e.descartadas, fallidas: e.fallidas, codigoCsv: escrito.ok ? null : escrito.codigo, pedidos: e.pedidos, corte: e.corte,
    sinPedir: e.corte === null ? 0 : o.lista.length - e.procesadas, rechazo: null, desdeDia: diaDe(o.desde), anteriores: e.anteriores,
  };
}

export interface ReporteHistoria {
  readonly lineas: readonly string[];
  /** 0 bien · 3 alguna especie quedó fuera · 7 corte · 1 error o sin CSV. */
  readonly codigoSalida: 0 | 1 | 3 | 7;
}

function lineasDeFallos(r: ResultadoHistoria): string[] {
  if (r.fallidas.length === 0) return [];
  return [`⚠️  ${r.fallidas.length} especie(s) quedaron fuera de la lista:`, ...r.fallidas.map((f) => `   · línea ${f.linea} · ${f.codigo}`)];
}

function lineasDeAnteriores(r: ResultadoHistoria): string[] {
  return r.anteriores.map((a) => `   · línea ${a.linea} · cierres anteriores a ${r.desdeDia}: ${a.cantidad}${a.cantidad > 0 && a.primerAnio !== null ? ` · primer cierre: ${a.primerAnio}` : ""}`);
}

function codigoDe(r: ResultadoHistoria): ReporteHistoria["codigoSalida"] {
  if (r.corte !== null) return SALIDA_CORTE;
  if (r.rechazo !== null || r.csv === null) return 1;
  return r.fallidas.length > 0 ? 3 : 0;
}

/** Conteos, códigos y números de línea (a stderr; el CSV va a stdout). Nunca nemotécnicos ni precios. */
export function reporteHistoria(r: ResultadoHistoria): ReporteHistoria {
  if (r.rechazo !== null) return { lineas: [`❌ ${r.rechazo} · la lista pasa de ${MAX_ESPECIES_CORRIDA} especies; no se pidió nada.`], codigoSalida: 1 };
  const resumen = `✅ ${r.conCierres} de ${r.especies} especie(s) con cierres · filas: ${r.filas} · barras descartadas: ${r.descartadas} · pedidos a Yahoo: ${r.pedidos}`;
  const corte = r.corte === null ? [] : [`⛔ CORTE · ${r.corte} · ${r.sinPedir} especie(s) sin terminar. No se pide nada más; el CSV trae solo las especies completas.`];
  const sinCsv = r.csv === null && r.codigoCsv !== null ? [`❌ ${r.codigoCsv} · no hay CSV que entregar.`] : [];
  return { lineas: [resumen, ...lineasDeAnteriores(r), ...lineasDeFallos(r), ...corte, ...sinCsv], codigoSalida: codigoDe(r) };
}

