/**
 * Los tres renglones de una línea de la hoja de vida (HOJA-1), puros, cada uno una `Seccion` con su motivo:
 * - «Próximo dividendo: $X · ex DD-mmm»: el decreto de la especie con fecha ex desde hoy más cercana (los `Proximo` de
 *   src/datos-oficiales/decretos: vigentes, no anulados). Sin decretos, «datos insuficientes».
 * - «Su plan: <regla>»: las reglas de la especie en la versión vigente del plan (`ReglaLeida` de src/plan/lectura.ts).
 * - «Proyección 12 m»: la mediana y el rango p5–p95 a 12 meses que da `escenariosEspecie` (src/operar/decision), DESDE EL PRECIO
 *   ACTUAL, con los mismos parámetros, trayectorias y semilla de /operar. Con la historia corta o sin cierres, el motor no da
 *   cifras y el renglón dice «datos insuficientes». «Según la historia, no es una predicción.»
 *   Los escenarios son los de `escenariosHoja` (proyeccion.ts); es síncrono y bloquea: ver `conTurno` en `armarRenglonProyeccion`.
 * Informa; no recomienda comprar, vender ni mantener.
 */
import type { Prisma } from "@prisma/client";
import type { Proximo, ProximoEnUsd } from "../../datos-oficiales/decretos/proximos";
import { escenariosHoja, proyeccionDeEscenarios, type EscenariosHoja, type ProyeccionHoja } from "./proyeccion";
import type { DatosEspecie, RenglonDividendo, RenglonPlan, RenglonProyeccion, Seccion } from "./tipos";

const insuficiente = (motivo: Extract<Seccion<never>, { tipo: "DATOS_INSUFICIENTES" }>["motivo"]): Seccion<never> => ({ tipo: "DATOS_INSUFICIENTES", motivo });

/** Un decreto de la especie, en pesos o en USD, con lo que el renglón necesita (el USD en dólares, sin convertir). */
interface Candidato {
  readonly id: string;
  readonly cuota: number;
  readonly moneda: "COP" | "USD";
  readonly valorPorAccion: Prisma.Decimal;
  readonly fechaEx: Date;
  readonly fechaPago: Date;
  readonly tipo: RenglonDividendo["tipo"];
  readonly instrumentoId: string;
  readonly tenencia: bigint;
  /** En su moneda. */
  readonly bruto: Prisma.Decimal | null;
}

const deProximo = (p: Proximo): Candidato => ({ id: p.id, cuota: p.cuota, moneda: "COP", valorPorAccion: p.valorPorAccion, fechaEx: p.fechaEx, fechaPago: p.fechaPago, tipo: p.tipo, instrumentoId: p.instrumentoId, tenencia: p.tenencia, bruto: p.brutoEstimado });
const deUsd = (p: ProximoEnUsd): Candidato => ({ id: p.id, cuota: p.cuota, moneda: "USD", valorPorAccion: p.valorPorAccionUsd, fechaEx: p.fechaEx, fechaPago: p.fechaPago, tipo: p.tipo, instrumentoId: p.instrumentoId, tenencia: p.tenencia, bruto: p.brutoEstimadoUsd });

const porFecha = (a: Candidato, b: Candidato, campo: "fechaEx" | "fechaPago"): number =>
  a[campo].getTime() - b[campo].getTime() || a.cuota - b.cuota || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function aRenglon(p: Candidato, estado: RenglonDividendo["estado"], bruto: Prisma.Decimal | null): RenglonDividendo {
  const comun = { estado, fechaEx: p.fechaEx, fechaPago: p.fechaPago, tipo: p.tipo };
  return p.moneda === "USD"
    ? { ...comun, moneda: "USD", valorPorAccionUsd: p.valorPorAccion, brutoEstimado: null, brutoEstimadoUsd: bruto }
    : { ...comun, moneda: "COP", valorPorAccion: p.valorPorAccion, brutoEstimado: bruto, brutoEstimadoUsd: null };
}

/**
 * «Próximo dividendo»: el decreto de la especie con ex ≥ hoy más cercana, en pesos o en USD (DIV-USD: el dólar se dice con su moneda y sin convertir,
 * y su bruto nunca va en `brutoEstimado`, que es en pesos). Si no hay, pero hay uno con ex pasada y pago ≥ hoy y con dinero por recibir (bruto
 * estimado > 0, en su moneda), «Pago pendiente» con su monto y su fecha de pago. Solo sin ninguno, «sin decretos». Los dos filtros se aplican
 * aquí: lo que llegue en una lista que no le toca (otra especie, otra fecha) no cuenta.
 */
export function armarRenglonDividendo(d: DatosEspecie): Seccion<RenglonDividendo> {
  const proximo = [...d.proximos.map(deProximo), ...d.proximosUsd.map(deUsd)]
    .filter((p) => p.instrumentoId === d.instrumento.id && p.fechaEx.getTime() >= d.hoy.getTime())
    .sort((a, b) => porFecha(a, b, "fechaEx"))[0];
  if (proximo !== undefined) return { tipo: "OK", valor: aRenglon(proximo, "PROXIMO", proximo.tenencia > 0n ? proximo.bruto : null) };
  const pendiente = [...d.pagosPendientes.map(deProximo), ...d.pagosPendientesUsd.map(deUsd)]
    .filter((p) => p.instrumentoId === d.instrumento.id && p.fechaEx.getTime() < d.hoy.getTime() && p.fechaPago.getTime() >= d.hoy.getTime() && p.bruto !== null && p.bruto.gt(0))
    .sort((a, b) => porFecha(a, b, "fechaPago"))[0];
  if (pendiente === undefined) return insuficiente("SIN_DECRETOS");
  return { tipo: "OK", valor: aRenglon(pendiente, "PAGO_PENDIENTE", pendiente.bruto) };
}

export function armarRenglonPlan(d: DatosEspecie): Seccion<RenglonPlan> {
  if (d.versionPlan === null) return insuficiente("SIN_REGLA");
  const reglas = d.reglas.filter((r) => r.instrumentoId === d.instrumento.id).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (reglas.length === 0) return insuficiente("SIN_REGLA");
  return { tipo: "OK", valor: { version: d.versionPlan, reglas } };
}

/** El renglón de 12 m a partir de escenarios YA simulados: no vuelve a correr el motor. `referencia`: el mismo precio con el que se simularon. */
export function renglonDeEscenarios(c: Seccion<EscenariosHoja>, referencia: Prisma.Decimal | null): Seccion<RenglonProyeccion> {
  if (c.tipo !== "OK") return c;
  const abanico = c.valor.escenarios.abanicos.get(12);
  if (abanico === undefined || referencia === null) return { tipo: "ERROR", codigo: "CALCULO_FALLIDO" };
  return { tipo: "OK", valor: { meses: 12, referencia, mediana: abanico.p50, rango: { p5: abanico.p5, p95: abanico.p95 } } };
}

/**
 * `referencia`: el precio actual (el de Yahoo del día o, sin él, el último cierre); null, no positivo o no finito no se proyecta.
 * Los escenarios son los de `escenariosHoja` (src/operar/hoja/proyeccion.ts): los mismos del plegable «Proyección», con la historia
 * recortada a ANIOS_HISTORIA_MAX. SÍNCRONO Y BLOQUEANTE: simula 2.000 trayectorias en el hilo del proceso, así que quien lo llama lo
 * corre dentro de `conTurno` (`@/app/proyecciones/turno`), con su propia clave `:hoja`; aquí no se toma ningún turno. Si la carga
 * también arma el plegable, use `armarProyeccionYRenglon`: simula UNA vez para los dos.
 */
export function armarRenglonProyeccion(d: DatosEspecie, referencia: Prisma.Decimal | null): Seccion<RenglonProyeccion> {
  return renglonDeEscenarios(escenariosHoja(d, referencia), referencia);
}

/**
 * El renglón «Proyección 12 m» y el plegable «Proyección» de una carga, con UNA sola simulación (HOJA-SEC ALTO-1): el renglón es el
 * horizonte de 12 m de los mismos escenarios. Mismas reglas de bloqueo que `armarRenglonProyeccion`: dentro de `conTurno`.
 */
export function armarProyeccionYRenglon(d: DatosEspecie, referencia: Prisma.Decimal | null, fechaReferencia: Date = d.hoy): { readonly renglon: Seccion<RenglonProyeccion>; readonly proyeccion: Seccion<ProyeccionHoja> } {
  const comun = escenariosHoja(d, referencia);
  return { renglon: renglonDeEscenarios(comun, referencia), proyeccion: proyeccionDeEscenarios(d, comun, fechaReferencia) };
}
