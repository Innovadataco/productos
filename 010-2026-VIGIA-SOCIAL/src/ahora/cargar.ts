/** Todo lo que «Ahora» necesita de la base, con la transacción de quien pregunta. Solo lee. */
import type { Transaccion } from "@/db/con-cliente";
import { TEMA_OTRO } from "@/clasificador/etiquetas";
import { cuentaConectada, type CuentaDeX } from "@/conexion-x/cuenta-conectada";
import { leerGastoParaPantalla } from "@/gasto/pantalla";
import { AJUSTES_DE_LECTURA } from "@/lectura/ajustes";
import { datosDePantalla } from "@/lectura/para-pantalla";
import type { LecturaAhora, MotivoSinAnalizar, PendientesAhora } from "@/pantallas/contrato/ahora";
import { leerParametro } from "@/parametros/leer";
import { contar, type Conteo, type ConteoDePeriodo, type ConteoDeTema, type Periodo } from "./consulta";
import { lecturaDe } from "./lectura-de";
import type { Regla } from "./nivel";
import type { Resumen, TemaDeHoy, TramoResumen } from "./resumen";
import { inicioDeHora, medianocheDe, momentoDe, tramosDeHoy } from "./tiempo";

const MINUTO_MS = 60_000;
const HORA_MS = 60 * MINUTO_MS;
/** El orden de los periodos en la consulta; los tramos de hoy van detrás. */
const VENTANA = 0;
const ANTERIOR = 1;
const HOY = 2;
const PRIMER_TRAMO = 3;

export interface OpcionesAhora {
  readonly ahora: Date;
  readonly entorno?: Readonly<Record<string, string | undefined>>;
}

export interface Cargado {
  readonly resumen: Resumen;
  readonly regla: Regla;
  readonly lectura: LecturaAhora;
  readonly pendientes: PendientesAhora;
  /** `false`: nunca ha terminado una lectura. */
  readonly haLeido: boolean;
}

interface FilaDeFuente {
  readonly fuente: "menciones" | "propias";
  readonly marcaEn: Date | null;
  readonly porPagina: number | null;
  readonly posibleHueco: boolean;
  readonly dudosoHasta: Date | null;
}

interface Base {
  readonly ahora: Date;
  readonly zona: string;
  readonly ventanaMin: number;
  readonly retencionMs: number;
  readonly temas: readonly string[] | null;
  readonly configurado: boolean;
  readonly umbral: number;
  readonly menciones: FilaDeFuente | null;
  readonly lectura: LecturaAhora;
}

const leerFuentes = (tx: Transaccion) => tx.$queryRaw<FilaDeFuente[]>`
  SELECT fuente, marca_en AS "marcaEn", por_pagina::int AS "porPagina", posible_hueco AS "posibleHueco",
    dudoso_hasta AS "dudosoHasta" FROM lectura_fuente`;

/** Los nombres valen solo para la cuenta que se conectó; sin conectar, basta con que estén. */
async function hayPersona(tx: Transaccion, cuenta: CuentaDeX | null): Promise<boolean> {
  const [persona] = await tx.$queryRaw<Array<{ cuentaXId: string }>>`SELECT cuenta_x_id AS "cuentaXId" FROM persona_vigilada`;
  return persona !== undefined && (cuenta === null || persona.cuentaXId === cuenta.xId);
}

/** Lo que no son conteos. Va antes que ellos: si una lectura termina en medio, se cuenta de más y no de menos. */
async function leerBase(tx: Transaccion, o: OpcionesAhora): Promise<Base> {
  const { ahora, entorno = process.env } = o;
  const cuenta = await cuentaConectada(tx);
  const fuentes = await leerFuentes(tx);
  const menciones = fuentes.find((f) => f.fuente === "menciones") ?? null;
  const zona = (await leerParametro(tx, "zona_horaria", entorno)).valor;
  const ventanaMin = (await leerParametro(tx, "alerta_ventana_min", entorno)).valor;
  const retencionTextoHoras = (await leerParametro(tx, "retencion_texto_horas", entorno)).valor;
  const temas = (await leerParametro(tx, "temas", entorno)).valor;
  const porPagina = fuentes.find((f) => f.fuente === "propias")?.porPagina ?? null;
  const datos = datosDePantalla({
    ajustes: { ...AJUSTES_DE_LECTURA, retencionTextoHoras },
    cuenta: cuenta ? { id: cuenta.xId, esDuenoDeLaApp: cuenta.esDuena } : undefined,
    propias: { recorrido: porPagina === null ? null : { porPagina } },
  });
  const gasto = await leerGastoParaPantalla(tx, { ahora, entorno, ...datos });
  const lectura = lecturaDe({
    ahora, zona, ventanaMin, gasto,
    topeSinRemedio: gasto.topeMicroUsd < datos.lecturaMinimaMicroUsd,
    conectada: cuenta !== null,
    ultimaEn: menciones?.marcaEn ?? null,
    intervaloMin: (await leerParametro(tx, "intervalo_lectura_min", entorno)).valor,
  });
  return {
    ahora, zona, ventanaMin, temas, menciones, lectura,
    retencionMs: retencionTextoHoras * HORA_MS,
    configurado: temas !== null && (await hayPersona(tx, cuenta)),
    umbral: (await leerParametro(tx, "alerta_autores", entorno)).valor,
  };
}

/** En la base las horas llegan al milisegundo: (a, b] es [a + 1 ms, b + 1 ms). */
const trasDe = (ms: number): Date => new Date(ms + 1);

function periodosDe({ ahora, zona, ventanaMin }: Base, tramos: readonly Date[]): readonly Periodo[] {
  const t = ahora.getTime();
  const largo = ventanaMin * MINUTO_MS;
  const periodo = (desde: Date, hasta: Date, conTemas = false): Periodo => ({
    desde, desdeHora: inicioDeHora(desde, zona), hasta, conTemas,
  });
  return [
    periodo(trasDe(t - largo), trasDe(t), true),
    periodo(trasDe(t - 2 * largo), trasDe(t - largo)),
    periodo(tramos[0]!, trasDe(t), true),
    ...tramos.map((desde, i) => periodo(desde, tramos[i + 1] ?? trasDe(t))),
  ];
}

/** Lo que X no alcanzó a entregar es más viejo que todo lo que sí: con menos recibidas desde que empezó, no es del periodo. */
const MENCIONES_PARA_UN_HUECO = AJUSTES_DE_LECTURA.maximoMenciones / 2;

/** Desde el minuto siguiente, que es lo que muestra la pantalla: la que llegó mientras empezaba la lectura es de ella. */
const trasLectura = (marcaEn: Date | null): Date | null =>
  marcaEn && new Date((Math.floor(marcaEn.getTime() / MINUTO_MS) + 1) * MINUTO_MS);

function resumenDe(b: Base, c: Conteo, periodos: readonly Periodo[], tramos: readonly [Date, ...Date[]]): Resumen {
  const t = b.ahora.getTime();
  // Lo que ya venció la web no lo ve, y no avisa que falta: lo que se conserva tiene que pasar del periodo entero.
  const seConserva = (k: number) => t - (periodos[k]!.desde.getTime() - 1) < b.retencionMs;
  const suma = (ks: readonly ConteoDePeriodo[]) => ks.reduce((n, p) => n + p.menciones, 0);
  const recibidasDesde = (k: number) => {
    if (k === ANTERIOR) return suma(c.periodos.slice(VENTANA, ANTERIOR + 1));
    return k < PRIMER_TRAMO ? c.periodos[k]!.menciones : suma(c.periodos.slice(k));
  };
  const conHueco = (k: number) =>
    b.menciones !== null &&
    ((b.menciones.posibleHueco && recibidasDesde(k) >= MENCIONES_PARA_UN_HUECO) ||
      (b.menciones.dudosoHasta !== null && periodos[k]!.desde <= b.menciones.dudosoHasta));
  const seSabenLasCuentas = (k: number, sinCuenta: number) => sinCuenta === 0 && seConserva(k) && !conHueco(k);
  const periodo = (k: number) => {
    const { sinCuenta, periodo: _p, autoresEnContraOPendientes: todas, ...n } = c.periodos[k]!;
    return { ...n, autoresEnContraOPendientes: seSabenLasCuentas(k, sinCuenta) ? todas : null };
  };
  const ventana = periodo(VENTANA);
  const anterior = periodo(ANTERIOR);
  const marca = b.menciones?.marcaEn?.getTime() ?? -Infinity;
  const parcialEn = c.guardadaEn === null ? null : new Date(c.guardadaEn);
  const cubierta = marca >= periodos[ANTERIOR]!.hasta.getTime() - 1;
  const { autoresEnContra: _a, autoresEnContraOPendientes: _b, ...hoy } = periodo(HOY);
  const leidoHoy = marca >= periodos[HOY]!.desde.getTime();
  const aTramo = (desde: Date, i: number): TramoResumen => ({ desde, ...periodo(PRIMER_TRAMO + i) });
  const [medianoche, ...siguientes] = tramos;
  const deTema = (k: number, nombre: string): ConteoDeTema | undefined =>
    c.temas.find((x) => x.periodo === k && x.tema === nombre);
  return {
    ahora: b.ahora,
    zona: b.zona,
    ventanaMin: b.ventanaMin,
    configurado: b.configurado,
    ventana: {
      ...ventana,
      temas: c.temas.filter((x) => x.periodo === VENTANA).map(({ tema, autores }) => ({ nombre: tema, autores })),
    },
    anterior: { autoresEnContraOPendientes: cubierta ? anterior.autoresEnContraOPendientes : null },
    hoy: { ...hoy, completo: leidoHoy && parcialEn === null && seConserva(HOY) && !conHueco(HOY) },
    parcialEn,
    temas: (b.temas ?? []).map((nombre): TemaDeHoy => {
      const x = deTema(HOY, nombre);
      const completo = seSabenLasCuentas(HOY, x?.sinCuenta ?? 0);
      return { nombre, enContra: x?.enContra ?? 0, enContraGravedadAlta: x?.alta ?? 0, autores: completo ? (x?.autores ?? 0) : null };
    }),
    gravedadAlta: {
      ...c.graves,
      recientes: c.gravesRecientes.map(({ en, tema }) => ({ en: new Date(en), tema: tema === TEMA_OTRO ? null : tema })),
    },
    tramos: [aTramo(medianoche, 0), ...siguientes.map((desde, i) => aTramo(desde, i + 1))],
    pendientes: {
      sinAnalizar: c.pendientes.sinAnalizar,
      masViejaEn: c.pendientes.masViejaEn === null ? null : new Date(c.pendientes.masViejaEn),
      porRevisar: c.pendientes.porRevisar,
      vencidas: c.pendientes.vencidas,
    },
  };
}

function pendientesDe(r: Resumen, modeloNoResponde: boolean): PendientesAhora {
  const { sinAnalizar, masViejaEn, porRevisar, vencidas } = r.pendientes;
  const yaRespondio: MotivoSinAnalizar = modeloNoResponde ? "modelo_no_responde" : "en_cola";
  const motivo: MotivoSinAnalizar = r.configurado ? yaRespondio : "falta_configurar";
  return {
    sinAnalizar: masViejaEn && { cantidad: sinAnalizar, desde: momentoDe(masViejaEn, r.ahora, r.zona), motivo },
    porRevisar,
    vencidas,
  };
}

export async function cargar(tx: Transaccion, o: OpcionesAhora): Promise<Cargado> {
  const b = await leerBase(tx, o);
  const tramos = tramosDeHoy(b.ahora, b.zona);
  const periodos = periodosDe(b, tramos);
  const medianoche = medianocheDe(b.ahora, b.zona);
  const inicioDeVentana = periodos[VENTANA]!.desde;
  const conteo = await contar(tx, {
    ahora: b.ahora, periodos, medianoche, temas: b.temas ?? [], trasLectura: trasLectura(b.menciones?.marcaEn ?? null),
    gravesDesde: inicioDeVentana < medianoche ? inicioDeVentana : medianoche,
  });
  const resumen = resumenDe(b, conteo, periodos, tramos);
  return {
    resumen,
    regla: { umbral: b.umbral, lectura: b.lectura },
    lectura: b.lectura,
    pendientes: pendientesDe(resumen, conteo.pendientes.modeloNoResponde),
    haLeido: b.menciones?.marcaEn != null,
  };
}
