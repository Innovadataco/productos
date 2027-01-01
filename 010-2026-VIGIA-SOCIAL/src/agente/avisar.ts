/**
 * El ciclo de avisar: por cada cliente activo decide el nivel como «Ahora» (el mismo `cargar()` y `nivelDe()`) y lo
 * anota en la base, que encola. Aquí no se envía nada ni se usa X, el modelo o la clave maestra.
 */
import { crearLimiteDeAvisos } from "@/agente/avisos";
import { anotarSinCaer } from "@/agente/ciclo";
import { porCadaCliente } from "@/agente/por-cliente";
import type { Reloj } from "@/agente/reloj";
import { cargar } from "@/ahora/cargar";
import { nivelDe } from "@/ahora/nivel";
import { anotarNivel, purgarCola, tomarTurno, type NivelAnotado } from "@/avisos/pico";
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable, motivoMostrable } from "@/errores";
import type { EnTransaccion } from "@/gasto/transaccion";
import { leerParametro, resolverParametro } from "@/parametros/leer";
import type { Registro } from "@/registro/log";

export interface DepsAvisar {
  clientes(): Promise<readonly string[]>;
  enCliente(cliente: string): EnTransaccion;
  readonly reloj: Reloj;
  readonly registro: Registro;
  readonly entorno: Readonly<Record<string, string | undefined>>;
}

/** Con el pool de ocho del ejemplo, deja conexiones a los demás ciclos. */
const CLIENTES_A_LA_VEZ = 2;
/** Los que valen para todos los clientes desde el entorno. Deben valer igual en la web. */
const DEL_ENTORNO = ["alerta_autores", "alerta_ventana_min", "aviso_cierre_pico_min", "aviso_calma_min"] as const;

/** Uno mal puesto apaga el ciclo desde el arranque, en vez de fallar en cada cliente y cada minuto. */
function exigirParametros(entorno: DepsAvisar["entorno"]): void {
  for (const clave of DEL_ENTORNO) {
    try {
      resolverParametro(clave, null, entorno);
    } catch (error) {
      // El mensaje es propio: nombra la variable y el rango, nunca el valor.
      throw new ErrorMostrable((error as Error).message);
    }
  }
}

async function decidir(tx: Transaccion, { reloj, entorno }: DepsAvisar): Promise<NivelAnotado> {
  // Antes de leer: con un cambio de cuenta a medias se espera, y lo que se lea después ya es lo que dejó.
  if (!(await tomarTurno(tx))) return "nada";
  const { resumen, regla } = await cargar(tx, { ahora: reloj.ahora(), entorno });
  const calma = (await leerParametro(tx, "aviso_calma_min", entorno)).valor;
  const cierre = (await leerParametro(tx, "aviso_cierre_pico_min", entorno)).valor;
  // Con una ventana larga, lo que la alerta todavía mira no puede cerrar su pico.
  return anotarNivel(tx, {
    nivel: nivelDe(resumen, regla),
    calmaMin: Math.max(resumen.ventanaMin, calma),
    cierreMin: Math.max(resumen.ventanaMin, cierre),
  });
}

export function crearTareaAvisar(d: DepsAvisar): (senal: AbortSignal) => Promise<void> {
  exigirParametros(d.entorno);
  const toca = crearLimiteDeAvisos(() => d.reloj.ahora());
  let vueltas = 0;
  /** Una vez por hora por cada clave: decidir y purgar no se tapan entre sí. */
  const anotar = (mensaje: string, clave: string, cliente: string, error: unknown): void =>
    anotarSinCaer(mensaje, () => {
      if (!toca(clave)) return;
      d.registro.error(mensaje, { ciclo: "avisar", cliente, motivo: motivoMostrable(error) });
    });
  const alFallar = (cliente: string, error: unknown): void =>
    anotar("falló un cliente al avisar", cliente, cliente, error);
  const atender = async (cliente: string): Promise<void> => {
    try {
      const resultado = await d.enCliente(cliente)((tx) => decidir(tx, d));
      if (resultado === "abierto" || resultado === "cerrado") {
        d.registro.info("aviso anotado", { ciclo: "avisar", cliente, resultado });
      }
    } catch (error) {
      alFallar(cliente, error);
    }
    // En otra transacción: que decidir falle no deja la cola sin purgar.
    try {
      await d.enCliente(cliente)(purgarCola);
    } catch (error) {
      anotar("falló un cliente al purgar sus avisos", `purga:${cliente}`, cliente, error);
    }
  };
  return async (senal) => {
    const vuelta = vueltas++;
    await porCadaCliente(await d.clientes(), { vuelta, aLaVez: CLIENTES_A_LA_VEZ, senal, alFallar }, atender);
  };
}
