/**
 * El ciclo de clasificar: una llamada al modelo a la vez y una mención por cliente y ronda, para que la cola de uno no
 * haga esperar a los demás. No duerme dentro: con el modelo caído sale y vuelve en la vuelta siguiente.
 */
import { anotarSinCaer } from "@/agente/ciclo";
import { tratarMencion, type DepsDeMencion, type Paso } from "@/agente/clasificar-mencion";
import { crearEstadoDelModelo, type DepsDelModelo } from "@/agente/estado-del-modelo";
import { porCadaCliente } from "@/agente/por-cliente";
import type { PrepararCliente } from "@/analisis/cola";
import { vigilarContador } from "@/analisis/contador-vigilado";
import { duracionDelTurno } from "@/analisis/espera";
import { crearClasificador } from "@/clasificador/clasificador";
import { motivoMostrable } from "@/errores";

export interface DepsClasificar extends DepsDelModelo {
  readonly preparar: PrepararCliente;
  readonly plazoModeloMs: number;
}

interface DepsDeCliente extends DepsDeMencion {
  readonly preparar: PrepararCliente;
  readonly turnoMs: number;
}

/** Pasado este tiempo se cierra la tanda: quien falló en ella vuelve a tener turno en la siguiente. */
const TANDA_MAXIMA_MS = 60_000;

const NADA: Paso = Object.freeze({ cerrada: false, sigue: "seguir" });

/** Barre lo vencido y trata como mucho una mención de ese cliente. */
async function atender(d: DepsDeCliente, cliente: string, senal: AbortSignal): Promise<Paso> {
  await d.cola.barrerTurnosVencidos(cliente, d.reloj.ahora());
  const preparado = await d.preparar(cliente);
  if (!preparado || senal.aborted) return NADA;
  const { contador } = preparado.clasificador;
  const clasificador = crearClasificador({ ...preparado.clasificador, contador: vigilarContador(contador) });
  const tomada = await d.cola.tomar(cliente, { ahora: d.reloj.ahora(), turnoMs: d.turnoMs });
  if (!tomada) return NADA;
  return tratarMencion(d, { cliente, tomada, clasificador, abrir: preparado.abrir, senal });
}

interface Tanda {
  readonly saltados: Set<string>;
  cerradas: number;
  parada: boolean;
}

async function darRonda(d: DepsDeCliente, vuelta: number, senal: AbortSignal, tanda: Tanda): Promise<void> {
  const alFallar = (cliente: string, error: unknown): void => {
    tanda.saltados.add(cliente);
    d.registro.error("falló un cliente al clasificar", {
      ciclo: "clasificar",
      cliente,
      error: motivoMostrable(error),
    });
  };
  const ids = await d.cola.clientes();
  await porCadaCliente(ids, { vuelta, aLaVez: 1, senal, alFallar }, async (cliente) => {
    if (tanda.parada || tanda.saltados.has(cliente)) return;
    const { cerrada, sigue } = await atender(d, cliente, senal);
    if (cerrada) tanda.cerradas += 1;
    if (sigue === "saltar") tanda.saltados.add(cliente);
    if (sigue === "parar") tanda.parada = true;
  });
}

export function crearTareaClasificar(deps: DepsClasificar): (senal: AbortSignal) => Promise<void> {
  const { reloj, registro, preparar, cola } = deps;
  const modelo = crearEstadoDelModelo(deps);
  const turnoMs = duracionDelTurno(deps.plazoModeloMs);
  const d: DepsDeCliente = Object.freeze({ cola, reloj, registro, modelo, preparar, turnoMs });
  let vueltas = 0;

  return async (senal) => {
    if (!(await modelo.listo(senal))) return;
    const inicio = reloj.ahora().getTime();
    const tanda: Tanda = { saltados: new Set(), cerradas: 0, parada: false };
    const vuelta = vueltas++;
    const lleva = (): number => reloj.ahora().getTime() - inicio;
    let antes: number;
    // Sin una sola mención atendida en la ronda no hay avance: se sale.
    do {
      antes = tanda.cerradas;
      await darRonda(d, vuelta, senal, tanda);
    } while (tanda.cerradas > antes && !tanda.parada && !senal.aborted && lleva() < TANDA_MAXIMA_MS);
    if (tanda.cerradas === 0) return;
    // Cuenta también las que quedaron para otro intento.
    anotarSinCaer("menciones atendidas", () =>
      registro.info("menciones atendidas", { ciclo: "clasificar", cantidad: tanda.cerradas, duracionMs: lleva() }),
    );
  };
}
