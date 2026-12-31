/** Ciclo de cobro en UTC: puro. Es el único lugar donde se calcula. */
import { ErrorMostrable } from "@/errores";

export interface CicloCobro {
  readonly inicio: Date;
  /** Excluido. */
  readonly fin: Date;
}

export class ErrorDiaDeCicloInvalido extends ErrorMostrable {
  constructor() {
    super("Falta el día de inicio del ciclo de cobro o no es válido: VIGIA_CICLO_X_DIA, en el agente y en la web.");
    this.name = "ErrorDiaDeCicloInvalido";
  }
}

/** Cada ciclo trae un tope nuevo: ninguno puede ser más corto. */
const DIAS_MINIMOS = 28;
const MS_POR_DIA = 86_400_000;

export function esDiaDeCiclo(dia: number | undefined): dia is number {
  return dia !== undefined && Number.isInteger(dia) && dia >= 1 && dia <= 31;
}

function exigir(ahora: Date, dia: number | undefined): number {
  if (!esDiaDeCiclo(dia)) throw new ErrorDiaDeCicloInvalido();
  if (Number.isNaN(ahora.getTime())) throw new RangeError("Fecha inválida");
  return dia;
}

/** El día pedido de ese mes, o el último si el mes no llega. El mes puede salirse del año. */
function fechaDe(anio: number, mes: number, dia: number): Date {
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes, Math.min(dia, ultimo)));
}

const crear = (inicio: Date, fin: Date): CicloCobro =>
  Object.freeze({ inicio: new Date(inicio.getTime()), fin });

export function primerCiclo(ahora: Date, dia: number | undefined): CicloCobro {
  const valido = exigir(ahora, dia);
  const anio = ahora.getUTCFullYear();
  let mes = ahora.getUTCMonth();
  if (fechaDe(anio, mes, valido) > ahora) mes -= 1;
  return crear(fechaDe(anio, mes, valido), fechaDe(anio, mes + 1, valido));
}

/** Empieza en `inicio` y acaba en la primera fecha con ese día que quede a 28 días o más. */
function cicloDesde(inicio: Date, dia: number): CicloCobro {
  const minimo = inicio.getTime() + DIAS_MINIMOS * MS_POR_DIA;
  let mes = inicio.getUTCMonth();
  let fin = fechaDe(inicio.getUTCFullYear(), mes, dia);
  while (fin.getTime() < minimo) fin = fechaDe(inicio.getUTCFullYear(), (mes += 1), dia);
  return crear(inicio, fin);
}

/** El día nuevo rige desde el ciclo siguiente; un reloj que retrocede no abre otro. */
export function cicloVigente(actual: CicloCobro, ahora: Date, dia: number | undefined): CicloCobro {
  const valido = exigir(ahora, dia);
  if (Number.isNaN(actual.fin.getTime())) throw new RangeError("Fecha inválida");
  let ciclo = actual;
  while (ahora >= ciclo.fin) ciclo = cicloDesde(ciclo.fin, valido);
  return ciclo;
}
