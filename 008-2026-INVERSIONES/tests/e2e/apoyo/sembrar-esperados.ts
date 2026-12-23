/**
 * Siembra de los movimientos ESPERADOS para el E2E (INV-SPEC-18 · F4). La llama tests/e2e/zz-esperados.spec.ts, que ESCRIBE en la base e2e (por eso el prefijo «zz-»).
 * Cada llamada a `sembrarBaseEsperados` crea UNA especie propia con datos INVENTADOS (nada real), todo relativo a HOY (ningún literal de fecha): la de `sembrarDividendos`
 * (una compra de 100 acciones, un dividendo cobrado, un decreto pagado y un decreto futuro) y además un decreto futuro en dólares. `sembrarEsperados` inserta,
 * como dueño de la base (la tabla es de solo inserción y retiro), sus movimientos esperados:
 *   - COHERENTE: el del decreto futuro (100 acciones, la ex todavía no llegó), con la retención por confirmar;
 *   - VENCIDO: el del decreto ya pagado (su fecha de pago pasó y nadie lo confirmó);
 *   - USD SIN TRM: el del decreto en dólares, sin ninguna TRM (sin pesos);
 *   - AJENO: parece coherente (misma especie, ESPERADO) pero apunta al decreto futuro con OTRA clave natural: la unión lo descarta y NO debe verse (lo delata su cantidad, CANTIDAD_AJENA).
 * No toca ninguna otra tabla de montos ni la caja: los esperados no son caja.
 * Aquí también viven los helpers para leer por nombre los textos NUEVOS de src/esperados/textos.ts (si aún no existen, el fallo lo dice con todas sus letras).
 */
import { cifrarCrudo } from "../../../src/cifrado/campos";
import { claveDeEsperado } from "../../../src/esperados/planificar";
import * as TEXTOS from "../../../src/esperados/textos";
import { sumarDias } from "../../../src/plan/fechas";
import { fechaEnBogota } from "../../../src/precios/horario";
import { baseE2E } from "../cuentas";
import { sembrarDividendos } from "./sembrar-dividendos";

/** La cantidad del esperado AJENO: un valor que ningún otro texto de las pantallas dice («7.777», con el punto de miles). */
export const CANTIDAD_AJENA = 7777n;
export const CANTIDAD_AJENA_TEXTO = "7.777";

// ───────────── Los textos nuevos, por nombre ─────────────
const TODOS = TEXTOS as unknown as Record<string, unknown>;
export function textoNuevo(nombre: string): string {
  const v = TODOS[nombre];
  if (typeof v !== "string") throw new Error(`F4 rojo: «${nombre}» aún no existe como texto en src/esperados/textos.ts`);
  return v;
}
export function funcionNueva<A extends readonly unknown[]>(nombre: string): (...a: A) => string {
  const f = TODOS[nombre];
  if (typeof f !== "function") throw new Error(`F4 rojo: «${nombre}» aún no existe como función en src/esperados/textos.ts`);
  return f as (...a: A) => string;
}
export function columnasNuevas(): readonly string[] {
  const c = TODOS["ESPERADOS_COLUMNAS"];
  if (!Array.isArray(c)) throw new Error("F4 rojo: «ESPERADOS_COLUMNAS» aún no existe en src/esperados/textos.ts");
  return c as readonly string[];
}
/** «calculado el» (lo que antecede a la fecha en etiquetaCalculado), sin copiar la frase. */
export const prefijoCalculado = (): string => funcionNueva<[Date]>("etiquetaCalculado")(new Date(0)).replace(/\d.*$/, "").trim();

// ───────────── La siembra ─────────────
export interface DecretoSembrado {
  readonly id: string;
  readonly fechaAnuncio: Date;
  readonly fechaEx: Date;
  readonly fechaPago: Date;
}
export interface BaseEsperados {
  readonly nemo: string;
  readonly idEspecie: string;
  /** Los tres decretos vigentes de la especie: el pagado, el futuro en pesos y el futuro en dólares. */
  readonly decretoPagado: DecretoSembrado;
  readonly decretoFuturo: DecretoSembrado;
  readonly decretoUsd: DecretoSembrado;
}

export async function sembrarBaseEsperados(sufijoCorto: string): Promise<BaseEsperados> {
  const db = baseE2E();
  const { nemo } = await sembrarDividendos(sufijoCorto);
  const hoy = fechaEnBogota(new Date());
  const d = (dias: number): Date => sumarDias(hoy, dias);
  const dueno = await db.usuario.findFirstOrThrow({ where: { rol: "DUENO" }, select: { id: true } });
  const especie = await db.instrumento.findFirstOrThrow({ where: { nemotecnico: nemo }, select: { id: true } });
  // El decreto en dólares (el tercero de la especie): lo demás de la especie ya lo sembró sembrarDividendos.
  const carga = await db.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: `decretos-usd-${nemo}.ficticio.csv`, sha256: `u${nemo}`.padEnd(64, "d").slice(0, 64), estado: "CARGADO", cargadoPorId: dueno.id } });
  const llave = { tipoFuente: "REGISTRO_DECRETOS" as const, claveNatural: `du${nemo}`.toLowerCase().padStart(64, "0"), ocurrencia: 1 };
  const fila = await db.filaFuente.create({ data: { ...llave, primeraCargaId: carga.id, primeraFilaNo: 1, crudo: cifrarCrudo({ especie: nemo, valor: "0.2" }, llave) } });
  const usd = await db.dividendoDecretado.create({
    data: { filaFuenteId: fila.id, instrumentoId: especie.id, tipo: "ORDINARIO", valorPorAccion: "0.2", fechaAnuncio: d(-3), cuota: 1, fechaEx: d(40), fechaPago: d(70), moneda: "USD", referenciaOficial: "https://www.superfinanciera.gov.co/ficticio/decreto-usd-e2e" },
    select: { id: true, fechaAnuncio: true, fechaEx: true, fechaPago: true },
  });
  const vigentes = await db.dividendoDecretado.findMany({
    where: { instrumentoId: especie.id, moneda: "COP", reemplazadoEn: null }, orderBy: { fechaAnuncio: "asc" }, select: { id: true, fechaAnuncio: true, fechaEx: true, fechaPago: true },
  });
  if (vigentes.length !== 2) throw new Error(`la siembra de dividendos debía dejar dos decretos en pesos y dejó ${vigentes.length}`);
  return { nemo, idEspecie: especie.id, decretoPagado: vigentes[0]!, decretoFuturo: vigentes[1]!, decretoUsd: usd };
}

/** Inserta los cuatro esperados (ver arriba). Devuelve cuántos son visibles (3) y cuántos se descartan (1). */
export async function sembrarEsperados(base: BaseEsperados): Promise<{ readonly visibles: number; readonly descartados: number }> {
  const db = baseE2E();
  const natural = (anuncio: Date, cuota: number) => ({ instrumentoId: base.idEspecie, tipoDividendo: "ORDINARIO" as const, fechaAnuncio: anuncio, cuota });
  const comun = (decreto: DecretoSembrado, anuncio: Date = decreto.fechaAnuncio, cuota = 1) => ({
    tipo: "DIVIDENDO", clave: claveDeEsperado(natural(anuncio, cuota)), version: 1, instrumentoId: base.idEspecie, tipoDividendo: "ORDINARIO" as const, fechaAnuncio: anuncio,
    cuota, decretoId: decreto.id, decretoVersion: 1, estado: "ESPERADO", fechaDerecho: decreto.fechaEx, fechaPago: decreto.fechaPago, retencionOrigen: "SIN_DATO",
  });
  // COHERENTE: 100 acciones × 5 = 500 en pesos, la ex todavía no llegó (la cantidad puede cambiar).
  await db.movimientoEsperado.create({
    data: { ...comun(base.decretoFuturo), cantidad: 100n, cantidadFija: false, monedaDecreto: "COP", valorPorAccion: "5", bruto: "500", brutoCop: "500.00", netoCop: "500.00", provisional: false },
  });
  // VENCIDO: 100 × 4,505 = 450,5; la fecha de pago ya pasó y sigue esperado.
  await db.movimientoEsperado.create({
    data: { ...comun(base.decretoPagado), cantidad: 100n, cantidadFija: true, monedaDecreto: "COP", valorPorAccion: "4.505", bruto: "450.5", brutoCop: "450.50", netoCop: "450.50", provisional: false },
  });
  // USD SIN TRM: 100 × 0,2 = US$ 20 y ningún monto en pesos.
  await db.movimientoEsperado.create({
    data: { ...comun(base.decretoUsd), cantidad: 100n, cantidadFija: false, monedaDecreto: "USD", valorPorAccion: "0.2", bruto: "20", brutoCop: null, netoCop: null, provisional: true },
  });
  // AJENO: una clave natural distinta (cuota 2, otro anuncio) que apunta al decreto futuro: la unión lo descarta.
  await db.movimientoEsperado.create({
    data: { ...comun(base.decretoFuturo, sumarDias(base.decretoFuturo.fechaAnuncio, -15), 2), cantidad: CANTIDAD_AJENA, cantidadFija: false, monedaDecreto: "COP", valorPorAccion: "5", bruto: "38885", brutoCop: "38885.00", netoCop: "38885.00", provisional: false },
  });
  return { visibles: 3, descartados: 1 };
}

/** Cuántos esperados ajenos hay vigentes en toda la base e2e (uno por cada siembra): es el número que el aviso de descartados debe decir. */
export async function ajenosVigentes(): Promise<number> {
  return baseE2E().movimientoEsperado.count({ where: { cantidad: CANTIDAD_AJENA, reemplazadoEn: null } });
}
