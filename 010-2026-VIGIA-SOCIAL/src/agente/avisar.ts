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
import { motivoMostrable } from "@/errores";
import type { EnTransaccion } from "@/gasto/transaccion";
import { leerParametro, resolverParametro } from "@/parametros/leer";
import { revisarParametros } from "@/parametros/revisar";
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
/**
 * Los que «Ahora» y este ciclo pueden tomar del entorno; deben valer igual en la web. `temas` no: su variable da error
 * a propósito en el cliente que no los tenga cargados.
 */
const DEL_ENTORNO = [
  "intervalo_lectura_min", "zona_horaria", "retencion_texto_horas", "tope_x_ciclo_microusd", "tope_x_propio_microusd",
  "dudoso_x_dia_microusd", "pausa_x_fallas", "pausa_x_inicial_min", "pausa_x_maxima_min", "ciclo_x_dia",
  "alerta_autores", "alerta_ventana_min", "aviso_cierre_pico_min", "aviso_calma_min",
] as const;

/** El motivo de la primera variable mal puesta: nombra la variable y el rango, nunca el valor. */
function variableMala(entorno: DepsAvisar["entorno"]): string | null {
  for (const clave of DEL_ENTORNO) {
    try {
      resolverParametro(clave, [], entorno);
    } catch (error) {
      return motivoMostrable(error);
    }
  }
  return null;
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

/** Con una variable mala el ciclo queda apagado: lo dice al arrancar y cada hora. */
function apagado(d: DepsAvisar, toca: (clave: string) => boolean, motivo: string): () => Promise<void> {
  const decir = (): void =>
    anotarSinCaer("ciclo apagado", () => {
      if (toca("entorno")) d.registro.warn("ciclo apagado", { ciclo: "avisar", motivo });
    });
  decir();
  return async () => decir();
}

export function crearTareaAvisar(d: DepsAvisar): (senal: AbortSignal) => Promise<void> {
  const toca = crearLimiteDeAvisos(() => d.reloj.ahora());
  const motivo = variableMala(d.entorno);
  if (motivo !== null) return apagado(d, toca, motivo);
  let vueltas = 0;
  /** Una vez por hora por cada clave: decidir y purgar no se tapan entre sí. */
  const anotar = (mensaje: string, clave: string, cliente: string, error: unknown): void =>
    anotarSinCaer(mensaje, () => {
      if (!toca(clave)) return;
      d.registro.error(mensaje, { ciclo: "avisar", cliente, motivo: motivoMostrable(error) });
    });
  const alFallar = (cliente: string, error: unknown): void =>
    anotar("falló un cliente al avisar", cliente, cliente, error);
  /** Cada ajuste ilegible, una vez por hora, con la clave, la versión y qué rige; sin el valor. */
  const revisarSusAjustes = async (cliente: string): Promise<void> => {
    try {
      const ilegibles = await d.enCliente(cliente)(function revisarAjustes(tx) {
        return revisarParametros(tx, d.entorno);
      });
      for (const { clave, version, rige } of ilegibles) {
        if (!toca(`ajuste:${cliente}:${clave}`)) continue;
        d.registro.warn("un ajuste guardado no se puede leer", { ciclo: "avisar", cliente, clave, version, rige });
      }
    } catch (error) {
      anotar("falló un cliente al revisar sus ajustes", `ajustes:${cliente}`, cliente, error);
    }
  };
  const atender = async (cliente: string): Promise<void> => {
    // Antes de tomar el turno y en su propia transacción: ni espera a nadie ni se pierde si decidir falla.
    await revisarSusAjustes(cliente);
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
