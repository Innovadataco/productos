/**
 * Siembra de UN esperado en pesos con una cifra larga, para medir en el E2E que «Valor esperado» no se parte ni desborda a 320 px (INV-SPEC-18 · F4, arreglos de pantalla).
 * La llama tests/e2e/zz-esperados-desborde.spec.ts, que ESCRIBE en la base e2e (por eso el prefijo «zz-»). Datos INVENTADOS: la especie es la de `sembrarBaseEsperados`
 * (nemotécnico ZD…), un decreto propio en pesos de 1.234.567,8955 por acción y un esperado coherente de 100 acciones (100 × 1.234.567,8955 = 123.456.789,55 bruto, sin retención).
 * Todo relativo a HOY. No toca la caja ni otra tabla de montos.
 */
import { cifrarCrudo } from "../../../src/cifrado/campos";
import { claveDeEsperado } from "../../../src/esperados/planificar";
import { sumarDias } from "../../../src/plan/fechas";
import { fechaEnBogota } from "../../../src/precios/horario";
import { baseE2E } from "../cuentas";
import type { BaseEsperados } from "./sembrar-esperados";

/** Lo que la pantalla pinta para ese neto: textoPesos(123456789.55), que con decimales no los recorta. */
export const VALOR_LARGO_TEXTO = "$ 123.456.789,55";
const CUOTA = 6;

export async function sembrarEsperadoLargo(base: BaseEsperados): Promise<{ readonly valorTexto: string }> {
  const db = baseE2E();
  const hoy = fechaEnBogota(new Date());
  const d = (dias: number): Date => sumarDias(hoy, dias);
  const dueno = await db.usuario.findFirstOrThrow({ where: { rol: "DUENO" }, select: { id: true } });
  const carga = await db.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: `decretos-largo-${base.nemo}.ficticio.csv`, sha256: `l${base.nemo}`.padEnd(64, "e").slice(0, 64), estado: "CARGADO", cargadoPorId: dueno.id } });
  const llave = { tipoFuente: "REGISTRO_DECRETOS" as const, claveNatural: `dl${base.nemo}`.toLowerCase().padStart(64, "0"), ocurrencia: 1 };
  const fila = await db.filaFuente.create({ data: { ...llave, primeraCargaId: carga.id, primeraFilaNo: 1, crudo: cifrarCrudo({ especie: base.nemo, valor: "1234567.8955" }, llave) } });
  const anuncio = d(-1);
  const decreto = await db.dividendoDecretado.create({
    data: { filaFuenteId: fila.id, instrumentoId: base.idEspecie, tipo: "ORDINARIO", valorPorAccion: "1234567.8955", fechaAnuncio: anuncio, cuota: CUOTA, fechaEx: d(45), fechaPago: d(75), moneda: "COP", referenciaOficial: "https://www.superfinanciera.gov.co/ficticio/decreto-largo-e2e" },
    select: { id: true, fechaEx: true, fechaPago: true },
  });
  await db.movimientoEsperado.create({
    data: {
      tipo: "DIVIDENDO", clave: claveDeEsperado({ instrumentoId: base.idEspecie, tipoDividendo: "ORDINARIO", fechaAnuncio: anuncio, cuota: CUOTA }), version: 1, instrumentoId: base.idEspecie,
      tipoDividendo: "ORDINARIO", fechaAnuncio: anuncio, cuota: CUOTA, decretoId: decreto.id, decretoVersion: 1, estado: "ESPERADO", fechaDerecho: decreto.fechaEx, fechaPago: decreto.fechaPago,
      retencionOrigen: "SIN_DATO", cantidad: 100n, cantidadFija: false, monedaDecreto: "COP", valorPorAccion: "1234567.8955", bruto: "123456789.55", brutoCop: "123456789.55", netoCop: "123456789.55", provisional: false,
    },
  });
  return { valorTexto: VALOR_LARGO_TEXTO };
}

/**
 * Le pone a la especie sembrada un nemotécnico larguísimo y sin espacios (inventado: ZD… y letras): es la condición con la que el react-review reprodujo el desborde de la página entre 481 y
 * ~649 px (la columna «Especie» ensancha la tabla y la posición estática del <span class="sr"> de la fila de dólares cae fuera de la ventana). Con un nemotécnico de la BVC (≤ 12 letras) no se da.
 * Devuelve el nuevo nemotécnico.
 */
export async function nemotecnicoLargo(base: BaseEsperados): Promise<string> {
  const largo = `${base.nemo}_ESPECIE_FICTICIA_CON_UN_NOMBRE_MUY_LARGO_SIN_ESPACIOS_PARA_MEDIR`;
  await baseE2E().instrumento.update({ where: { id: base.idEspecie }, data: { nemotecnico: largo } });
  return largo;
}

/** Devuelve a la especie su nemotécnico de la siembra (el normal, corto): la pantalla lista los esperados de todas las especies y uno larguísimo ensancharía la tabla de las demás pruebas. */
export async function restaurarNemotecnico(base: BaseEsperados): Promise<void> {
  await baseE2E().instrumento.update({ where: { id: base.idEspecie }, data: { nemotecnico: base.nemo } });
}
