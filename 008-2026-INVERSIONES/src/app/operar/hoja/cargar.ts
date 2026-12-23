import "server-only";
/**
 * Lo que carga la hoja de vida de /operar (H10), con las condiciones de seguridad de pendientes-hoja.md:
 * 1. SOLO por `datosDeHoja` (el único punto de entrada: exige al dueño, valida el id y captura los errores de lectura). Se llama FUERA del `try`:
 *    la redirección a /ingresar y el 404 de la familia son excepciones de Next y pasan.
 * 2. La proyección SIMULA 2.000 trayectorias en el hilo del proceso: va dentro de `conTurno` con la clave propia `${usuarioId}:hoja` (un candado la exige).
 *    UNA sola simulación por carga (`armarProyeccionYRenglon`): el renglón de 12 m y el plegable salen de la misma. Si el turno se rechaza (en vuelo, frecuencia
 *    u ocupado), la hoja sale igual y lo dice con un texto, sin cifras.
 * 3. El precio de Yahoo del día y el análisis del portafolio son OPCIONALES: si fallan, la hoja sale con el último cierre y sin el riesgo.
 * 4. La vista no pasa de `TOPE_BYTES_VISTA_HOJA` (el guardián de `tope.ts`): si lo pasa, se registra `VISTA_DEMASIADO_GRANDE` y la pantalla recibe LECTURA_FALLIDA.
 * 5. Los esperados (INV-SPEC-18 · F4) son un EXTRA, como el precio de Yahoo: se leen una vez, DESPUÉS de `datosDeHoja`, y si su lectura falla la hoja sale igual con
 *    `esperado: null` en cada próximo y se registra solo el código ESPERADOS_NO_DISPONIBLES (nunca el mensaje, la URL, ids ni valores). Lo que no es de esperados se propaga como siempre.
 * 6. Un error de armado se registra (solo el código) y la pantalla recibe LECTURA_FALLIDA; nunca el mensaje del sistema.
 * Solo lectura. `hoy`: la fecha de negocio de Colombia (medianoche UTC); `ahora`: el reloj, para el precio del día y el turno.
 */
import type { PrismaClient } from "@prisma/client";
import { conTurno } from "@/app/proyecciones/turno";
import type { PrecioActualEntrada } from "@/operar/hoja/encabezado";
import { armarProyeccionYRenglon } from "@/operar/hoja/renglones";
import type { DatosEspecie } from "@/operar/hoja/tipos";
import { decimalDeFicha, precioYahooDelDia } from "@/operar/pantalla/precio-yahoo";
import { leerVigentesDelDia } from "@/precios/intradia/vigente";
import type { Tablero } from "@/tablero/calculo";
import { registrarFalloDeBase } from "../../_comun/sin-base";
import { leerAnalisisDelPortafolio } from "./analisis";
import { datosDeHoja } from "./datos";
import { esperadosDeLaHoja } from "./esperados";
import { bytesDeLaVista, TOPE_BYTES_VISTA_HOJA } from "./tope";
import { armarVistaHoja, referenciaDeLaHoja, type CalculoHoja } from "./vista";
import type { EsperadosPorDecreto, EstadoHoja } from "./tipos-vista";

const ORIGEN = "operar-hoja-carga";
/** El único texto que el registro lleva cuando no se pueden leer los esperados: un código propio, sin nada del sistema. */
const ESPERADOS_NO_DISPONIBLES = "ESPERADOS_NO_DISPONIBLES";

export interface PedidoHoja {
  readonly usuarioId: string;
  /** El valor crudo de `?especie=`: puede faltar, ser una lista o cualquier cosa; la validación es de `datosDeHoja`. */
  readonly especie: unknown;
  readonly hoy: Date;
  readonly ahora: Date;
  /** El tablero que /operar ya leyó para su informe: el análisis lo usa y no lo vuelve a leer. Sin él (otro llamador), el análisis lo lee. */
  readonly tablero?: Tablero;
}

/** El precio de Yahoo del día de la especie; si no hay barra de hoy o la lectura falla, null (al registro va solo el nombre del error). */
async function yahooDelDia(db: PrismaClient, datos: DatosEspecie, hoy: Date, ahora: Date): Promise<PrecioActualEntrada | null> {
  try {
    const p = precioYahooDelDia(await leerVigentesDelDia(db, datos.instrumento.id, hoy), ahora);
    return p === null ? null : { precio: decimalDeFicha(p.precio), hora: p.hora, viejo: p.viejo };
  } catch (error) {
    console.error(`[operar:hoja] el precio de Yahoo no se pudo leer; la hoja usa el último cierre (${error instanceof Error ? error.name : "desconocido"})`);
    return null;
  }
}

export async function cargarHoja(db: PrismaClient, pedido: PedidoHoja): Promise<EstadoHoja> {
  const { usuarioId, especie, hoy, ahora, tablero } = pedido;
  if (especie === undefined || especie === null || especie === "") return { tipo: "SIN_ELEGIR" };
  const datos = await datosDeHoja(db, especie, hoy);
  if (datos.tipo !== "OK") return { tipo: "ERROR", codigo: datos.tipo === "ERROR" ? datos.codigo : "LECTURA_FALLIDA" };
  try {
    // Lo que no depende una de otra se lee a la vez (cada lectura captura sus errores): el precio de Yahoo, el análisis y los esperados. Siempre DESPUÉS de `datosDeHoja`, que exige al dueño.
    const [yahoo, analisis, esperados] = await Promise.all([
      yahooDelDia(db, datos.valor, hoy, ahora), leerAnalisisDelPortafolio(db, hoy, tablero), esperadosOpcionales(db, datos.valor, hoy),
    ]);
    const { referencia, fecha } = referenciaDeLaHoja(datos.valor, yahoo);
    const turno = await conTurno(`${usuarioId}:hoja`, ahora.getTime(), async () => armarProyeccionYRenglon(datos.valor, referencia, fecha));
    const calculo: CalculoHoja = turno.ok
      ? { tipo: "CALCULADO", renglon: turno.valor.renglon, proyeccion: turno.valor.proyeccion, analisis }
      : { tipo: "RECHAZADO", motivo: turno.motivo, reintentarEnS: turno.reintentarEnS, analisis };
    const vista = armarVistaHoja({ datos: datos.valor, yahoo, calculo, esperados });
    // El guardián: lo que viaja al navegador no pasa del tope aunque alguna lista crezca sin acotar; no se entrega y se registra (sin ids ni cifras).
    const bytes = bytesDeLaVista(vista);
    if (bytes > TOPE_BYTES_VISTA_HOJA) {
      console.error(`[${ORIGEN}] VISTA_DEMASIADO_GRANDE: la vista pesa ${bytes} bytes y el tope es ${TOPE_BYTES_VISTA_HOJA}; no se entrega`);
      return { tipo: "ERROR", codigo: "LECTURA_FALLIDA" };
    }
    return { tipo: "OK", vista };
  } catch (error) {
    registrarFalloDeBase(ORIGEN, error);
    return { tipo: "ERROR", codigo: "LECTURA_FALLIDA" };
  }
}

/** Los esperados de la especie; si su lectura falla (rechazo, lanzamiento o un valor que no es Error), ninguno: la hoja sale sin ellos y el registro lleva solo el código. */
async function esperadosOpcionales(db: PrismaClient, datos: DatosEspecie, hoy: Date): Promise<EsperadosPorDecreto> {
  try {
    return await esperadosDeLaHoja(db, datos, hoy);
  } catch {
    console.error(ESPERADOS_NO_DISPONIBLES);
    return new Map();
  }
}
