/**
 * «Mi plan» · la ÚNICA escritura: guardar una especie, los generales o TODO el plan (todas las filas y los generales, motivo
 * «Mi plan: validación completa») crea UNA versión nueva del plan desde la vigente
 * (`crearVersionPlan`, que exige al dueño y numera con candado). La propuesta nunca llama a esto: solo la ruta
 * POST /api/plan/mi-plan, tras el clic del dueño. En orden:
 *   1. el dueño activo (AUTOR_NO_AUTORIZADO) · 2. la fila o los generales, traducidos y validados (nada «por definir»)
 *   3. la última versión debe ser la que vio el formulario (PLAN_CAMBIO) y no estar programada (PLAN_PROGRAMADO)
 *   4. las especies existen · 5. las reglas de la última, sin las vencidas, con lo que cambia reemplazado (lo que la fila
 *      reclama, H1: conflictos.ts; lo que no cabe en una fila se rechaza) y lo demás copiado tal cual · 6. `crearVersionPlan` con `ultimaEsperada` (un cambio que entre en medio da PLAN_CAMBIO).
 * Las versiones viejas, sus reglas y las decisiones atadas a ellas no se tocan.
 */
import type { PrismaClient } from "@prisma/client";
import { exigirDueno } from "../acceso";
import { MAX_REGLAS } from "../edicion/comun";
import { ErrorPlan, type ErrorCampo } from "../errores";
import { hoyDe, crearVersionPlan, type OpcionesPlan, type VersionCreada } from "../versiones";
import type { DatosRegla } from "../validar";
import { reglasDeGenerales } from "./generales";
import { leerReglasDeVersion } from "./leer-reglas";
import { leerEspecie, leerGeneralesPropuestos } from "./propuesta";
import { esGuardarTodo, type PedidoMiPlan } from "./leer-pedido";
import { reglasDeFila } from "./reglas-de-fila";
import { cambioDeEspecie } from "./se-quita";

const MOTIVO = "Mi plan: ";
export const MOTIVO_TODO = `${MOTIVO}validación completa`;

const conPrefijo = (prefijo: string, errores: readonly ErrorCampo[]): ErrorCampo[] => errores.map((e) => ({ campo: `${prefijo}.${e.campo}`, codigo: e.codigo }));

/** Un cambio del pedido: las reglas nuevas de una especie (o de los generales), ya traducidas y validadas. */
interface Cambio {
  readonly campo: string;
  readonly especieId: string | null;
  readonly reglas: readonly DatosRegla[];
}

/** Lo que cada fila del pedido pone (una fila, los generales o «Guardar todo»: todas las filas y los generales). */
function traducir(pedido: PedidoMiPlan, hoy: Date, tecnicas: ReadonlySet<string>): { readonly cambios: readonly Cambio[]; readonly errores: readonly ErrorCampo[] } {
  const generales: Cambio[] = pedido.generales === null ? [] : [{ campo: "generales", especieId: null, reglas: reglasDeGenerales(pedido.generales) }];
  const filas = pedido.filas.map((fila, i) => {
    // Una especie de solo lectura no se traduce ni se valida: «Guardar todo» la deja intacta (sus reglas se copian tal cual).
    if (tecnicas.has(fila.especieId)) return { cambio: null, errores: [] as ErrorCampo[] };
    const r = reglasDeFila(fila);
    if (!r.ok) return { cambio: null, errores: conPrefijo(`filas[${i}]`, r.errores) };
    // B5: solo cuenta el plazo de lo que lo lleva (un «No» o un «solo si»); un «Hasta» oculto no rige nada.
    const vencida = r.reglas.some((x) => x.plazoHasta !== null && x.plazoHasta.getTime() < hoy.getTime());
    const errores: ErrorCampo[] = vencida ? [{ campo: `filas[${i}].hasta`, codigo: "PLAZO_ANTES_DE_LA_VIGENCIA" }] : [];
    return { cambio: { campo: `filas[${i}]`, especieId: fila.especieId, reglas: r.reglas } as Cambio, errores };
  });
  return { cambios: [...filas.flatMap((f) => (f.cambio ? [f.cambio] : [])), ...generales], errores: filas.flatMap((f) => f.errores) };
}

/** Lo que la versión nueva quita de la última (lo que cada cambio reclama) y los cambios que no caben en una fila (H1). */
function repartir(cambios: readonly Cambio[], vigentes: readonly DatosRegla[], hoy: Date): { readonly quitadas: ReadonlySet<DatosRegla>; readonly fuera: readonly ErrorCampo[] } {
  const partes = cambios.map((c) => {
    if (c.especieId === null) return { quitadas: leerGeneralesPropuestos(vigentes, hoy).reclamadas as DatosRegla[], fuera: [] as ErrorCampo[] };
    const cambio = cambioDeEspecie(c.especieId, vigentes, hoy, c.reglas);
    return { quitadas: cambio.quitadas, fuera: cambio.fuera.length > 0 ? [{ campo: c.campo, codigo: "CONDICIONAL_FUERA_DE_FILA" }] : [] };
  });
  return { quitadas: new Set(partes.flatMap((p) => p.quitadas)), fuera: partes.flatMap((p) => p.fuera) };
}

/** El motivo de la versión: una especie, los generales o el plan completo. */
const motivoDe = (pedido: PedidoMiPlan, nemotecnicos: ReadonlyMap<string, string>): string =>
  esGuardarTodo(pedido) ? MOTIVO_TODO : pedido.especie === null ? `${MOTIVO}reglas generales` : `${MOTIVO}${nemotecnicos.get(pedido.especie)}`;

/** B4: una especie repetida en el pedido (cada fila debe ser de una especie distinta); el lector ya lo rechaza, y esto no depende de él. */
const repetidas = (pedido: PedidoMiPlan): ErrorCampo[] =>
  pedido.filas.flatMap((f, i) => (pedido.filas.findIndex((x) => x.especieId === f.especieId) === i ? [] : [{ campo: `filas[${i}].especie`, codigo: "ESPECIE_REPETIDA" }]));

export async function guardarMiPlan(db: PrismaClient, autorId: string, pedido: PedidoMiPlan, opciones: OpcionesPlan = {}): Promise<VersionCreada> {
  await exigirDueno(db, autorId);
  const hoy = hoyDe(opciones);
  const dobles = repetidas(pedido);
  if (dobles.length > 0) throw new ErrorPlan("DATOS_INVALIDOS", dobles);
  const ultima = await db.planVersion.findFirst({ orderBy: { version: "desc" }, select: { id: true, version: true, vigenteDesde: true } });
  const todas = ultima ? await leerReglasDeVersion(db, ultima.id) : [];
  const vigentes = todas.filter((r) => r.plazoHasta === null || r.plazoHasta.getTime() >= hoy.getTime());
  const tecnicas = new Set(pedido.filas.filter((f) => leerEspecie(f.especieId, vigentes, hoy).tecnica).map((f) => f.especieId));
  // Una especie de solo lectura no se guarda sola (un pedido a mano): se edita en el editor técnico del plan.
  if (pedido.especie !== null && tecnicas.has(pedido.especie)) throw new ErrorPlan("ESPECIE_SOLO_TECNICO", [{ campo: "filas[0]", codigo: "ESPECIE_SOLO_TECNICO" }]);
  const nuevas = traducir(pedido, hoy, tecnicas);
  if (nuevas.errores.length > 0) throw new ErrorPlan("DATOS_INVALIDOS", nuevas.errores);
  if ((ultima?.version ?? 0) !== pedido.versionBase) throw new ErrorPlan("PLAN_CAMBIO");
  if (ultima && ultima.vigenteDesde.getTime() > hoy.getTime()) throw new ErrorPlan("PLAN_PROGRAMADO");
  const ids = pedido.filas.map((f) => f.especieId);
  const especies = ids.length === 0 ? [] : await db.instrumento.findMany({ where: { id: { in: ids } }, select: { id: true, nemotecnico: true } });
  if (especies.length !== ids.length) throw new ErrorPlan("INSTRUMENTO_INEXISTENTE");
  const { quitadas, fuera } = repartir(nuevas.cambios, vigentes, hoy);
  if (fuera.length > 0) throw new ErrorPlan("DATOS_INVALIDOS", fuera);
  const reglas = [...vigentes.filter((r) => !quitadas.has(r)), ...nuevas.cambios.flatMap((c) => c.reglas)];
  if (reglas.length > MAX_REGLAS) throw new ErrorPlan("DATOS_INVALIDOS", [{ campo: "reglas", codigo: "REGLAS_DEMASIADAS" }]);
  const motivo = motivoDe(pedido, new Map(especies.map((e) => [e.id, e.nemotecnico ?? "especie"])));
  return crearVersionPlan(db, { vigenteDesde: hoy, motivo, reglas, autorId }, { hoy, ultimaEsperada: pedido.versionBase });
}
