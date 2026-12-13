/**
 * El informe de una evaluación (E7), sobre la carpeta de resultados: lee la plantilla y las corridas de cada modelo
 * (todas de los MISMOS casos: si no, CASOS_DISTINTOS), calcula las métricas por modelo y arma los pares a ciegas.
 * Escribe metricas.json, metricas.md, pares-a-ciegas.md y clave/clave-pares.json (0600, la clave en una subcarpeta 0700, sin pisar ninguno). Las fuentes de
 * los pares son modelos o «plantilla»; el texto de un modelo para un caso es el de su primera corrida publicada.
 */
import { FUENTE_LISTA, FUENTE_PLANTILLA } from "./argumentos";
import { ARCHIVOS, ErrorArchivos, leerCorridas, leerPlantilla, VERSION_ARCHIVOS, type CorridasLeidas } from "./archivos";
import { casosSimulacion } from "./casos";
import { calcularMetricas, calcularMetricasSimulacion, lineaBase } from "./metricas";
import { armarPares, claveDePares, paresEnMarkdown, paresSimulacionEnMarkdown, type TextosDeFuente } from "./pares";
import { metricasEnMarkdown, simulacionEnMarkdown } from "./reporte";
import type { Carpeta } from "./salida";
import type { PaqueteHechos, TipoCiego } from "../contrato";
import type { RegistroCorrida } from "./tipos";

export { FUENTE_LISTA, FUENTE_PLANTILLA };

const SALIDAS = Object.freeze([ARCHIVOS.metricasJson, ARCHIVOS.metricasMd, ARCHIVOS.pares, ARCHIVOS.subcarpetaClave]);

/** Completa: con su FIN COMPLETA y todas las corridas esperadas (casos × pasadas). */
const completitud = (leidas: CorridasLeidas, casos: number): { readonly esperadas: number; readonly completa: boolean } =>
  ({ esperadas: casos * leidas.cabecera.pasadas, completa: leidas.fin?.estado === "COMPLETA" });

export interface OpcionesInforme {
  readonly fuentes: readonly string[];
  readonly pares: number | "TODOS";
  readonly semilla: number;
}

export interface ResumenInforme {
  readonly modelos: number;
  readonly pares: number;
  readonly sinPar: number;
  /** Los modelos que cumplen el criterio automático de los tres tipos de hoy (falta la claridad). */
  readonly aptos: readonly string[];
  /** Los modelos que cumplen el criterio automático de SIMULACION (falta la claridad). */
  readonly aptosSimulacion: readonly string[];
}

/** El texto publicado de cada caso: el de la pasada 1 y, si no publicó, el de la 2. */
function textosDelModelo(registros: readonly RegistroCorrida[]): ReadonlyMap<string, string> {
  const textos = new Map<string, string>();
  for (const r of [...registros].sort((a, b) => a.pasada - b.pasada)) {
    if (r.estado === "PUBLICADO" && r.texto !== null && !textos.has(r.caso)) textos.set(r.caso, r.texto);
  }
  return textos;
}

const esSimulacion = (r: { readonly tipo: string }): boolean => r.tipo === "SIMULACION";

/** Las corridas de SIMULACION se miden contra los paquetes de los casos del código: si no son los mismos, CASOS_DISTINTOS. */
function paquetesDeSimulacion(registros: readonly RegistroCorrida[]): ReadonlyMap<string, PaqueteHechos<TipoCiego>> {
  const paquetes = new Map(casosSimulacion().map((c) => [c.id, c.paquete] as const));
  if (registros.some((r) => paquetes.get(r.caso)?.hash !== r.hechosHash)) throw new ErrorArchivos("CASOS_DISTINTOS");
  return paquetes;
}

export function escribirInforme(carpeta: Carpeta, o: OpcionesInforme): ResumenInforme {
  // Todo o nada: si ya hay algún archivo del informe, no se escribe ninguno (no quedan métricas sin sus pares).
  if (SALIDAS.some((nombre) => carpeta.existe(nombre))) throw new ErrorArchivos("INFORME_EXISTE");
  const plantilla = leerPlantilla(carpeta);
  const modelos = o.fuentes.filter((f) => f !== FUENTE_PLANTILLA && f !== FUENTE_LISTA);
  const corridas = modelos.map((modelo) => ({ modelo, leidas: leerCorridas(carpeta, modelo) }));
  if (corridas.some((c) => c.leidas.cabecera.casosHash !== plantilla.casosHash)) throw new ErrorArchivos("CASOS_DISTINTOS");
  const listas = new Map(plantilla.registros.flatMap((r) => (r.lista === undefined ? [] : [[r.caso, r.lista] as const])));
  if (o.fuentes.includes(FUENTE_LISTA) && listas.size === 0) throw new ErrorArchivos("SIN_LISTA");
  const casosDeHoy = plantilla.registros.filter((r) => !esSimulacion(r));
  const casosSim = plantilla.registros.filter(esSimulacion);
  // Los tres tipos de hoy y SIMULACION se miden aparte (límite, criterio y metas distintos).
  const metricas = casosDeHoy.length === 0 ? [] : corridas.map((c) => calcularMetricas(c.modelo, c.leidas.registros.filter((r) => !esSimulacion(r)), completitud(c.leidas, casosDeHoy.length)));
  const metricasSim = casosSim.length === 0 ? [] : corridas.map((c) => {
    const registros = c.leidas.registros.filter(esSimulacion);
    return calcularMetricasSimulacion(c.modelo, registros, paquetesDeSimulacion(registros), completitud(c.leidas, casosSim.length));
  });
  const base = lineaBase(casosDeHoy);
  const textos: TextosDeFuente[] = o.fuentes.map((fuente) => ({
    fuente,
    textos: fuente === FUENTE_LISTA
      ? listas
      : fuente === FUENTE_PLANTILLA
        ? new Map(plantilla.registros.flatMap((r) => (r.estado === "PUBLICADO" && r.texto !== null ? [[r.caso, r.texto] as const] : [])))
        : textosDelModelo(corridas.find((c) => c.modelo === fuente)?.leidas.registros ?? []),
  }));
  const pares = armarPares({ casos: plantilla.registros.map((r) => ({ id: r.caso, tipo: r.tipo })), fuentes: textos, cantidad: o.pares, semilla: o.semilla });
  const json = {
    version: VERSION_ARCHIVOS, origen: plantilla.origen, casosHash: plantilla.casosHash, lineaBase: base,
    modelos: metricas.map((m, i) => ({ ...m, fin: corridas[i]?.leidas.fin ?? null })),
    ...(casosSim.length === 0 ? {} : { simulacion: metricasSim.map((m, i) => ({ ...m, fin: corridas[i]?.leidas.fin ?? null })) }),
  };
  const soloSimulacion = pares.pares.length > 0 ? pares.pares.every((p) => p.tipo === "SIMULACION") : casosDeHoy.length === 0;
  carpeta.escribirArchivo(ARCHIVOS.metricasJson, `${JSON.stringify(json, null, 2)}\n`);
  carpeta.escribirArchivo(ARCHIVOS.metricasMd, [casosDeHoy.length === 0 ? "" : metricasEnMarkdown(metricas, base), casosSim.length === 0 ? "" : simulacionEnMarkdown(metricasSim)].filter((t) => t !== "").join("\n"));
  carpeta.escribirArchivo(ARCHIVOS.pares, soloSimulacion ? paresSimulacionEnMarkdown(pares.pares) : paresEnMarkdown(pares.pares));
  carpeta.subcarpeta(ARCHIVOS.subcarpetaClave).escribirArchivo(ARCHIVOS.clave, `${JSON.stringify(claveDePares(pares, o.semilla), null, 2)}\n`);
  return Object.freeze({
    modelos: corridas.length, pares: pares.pares.length, sinPar: pares.sinPar.length,
    aptos: Object.freeze(metricas.filter((m) => m.criterio.apto).map((m) => m.modelo)),
    aptosSimulacion: Object.freeze(metricasSim.filter((m) => m.criterio.apto).map((m) => m.modelo)),
  });
}
