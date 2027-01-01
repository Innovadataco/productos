/** Contador en memoria: gasto previo, tope por ciclo de cobro, dudoso por día UTC y freno de la reserva normal. */
import type { ContadorCiclo, ContadorDeModo, ModoContador, Negativa } from "@/gasto/ciclo";
import { cicloVigente, primerCiclo, type CicloCobro } from "@/gasto/ciclo-cobro";
import { frenado } from "@/gasto/freno";
import { detenidoLoPropio } from "@/gasto/tope-propio";
import type { ClaseDeGasto, Reserva } from "@/x/contador";

export interface Apunte {
  readonly modo: ModoContador;
  readonly ciclo: number;
  readonly cuando: Date;
  readonly peorCaso: number;
  readonly clase: ClaseDeGasto;
  estado: "abierta" | "confirmada" | "liberada" | "dudosa";
  costo?: number;
}

export interface OpcionesMemoria {
  readonly ahora: () => Date;
  readonly topeMicroUsd: number;
  readonly limiteDudosoMicroUsd: number;
  readonly diaDeCiclo: () => number;
  /** Con qué nace el primer ciclo. Por omisión, registrado en cero; `null`, sin registrar. */
  readonly gastoPrevio?: number | null;
  /** Por omisión, el del catálogo. */
  readonly topePropioMicroUsd?: () => number;
}

const dia = (fecha: Date) => fecha.toISOString().slice(0, 10);

/** Una reserva abierta pesa lo mismo que una dudosa. */
const esDudosa = (a: Apunte) => a.estado === "abierta" || a.estado === "dudosa";

function gastado(a: Apunte): number {
  if (esDudosa(a)) return a.peorCaso;
  return a.estado === "confirmada" ? (a.costo ?? 0) : 0;
}

const suma = (apuntes: readonly Apunte[]) => apuntes.reduce((total, a) => total + gastado(a), 0);

function reservaDe(a: Apunte): Reserva {
  const cerrar = async (estado: Apunte["estado"], costo?: number) => {
    if (a.estado !== "abierta") throw new Error("reserva cerrada dos veces");
    a.estado = estado;
    a.costo = costo;
  };
  return {
    confirmar: (costo) => cerrar("confirmada", costo),
    liberar: () => cerrar("liberada"),
    darPorGastado: () => cerrar("dudosa"),
  };
}

export function crearContadorMemoria(o: OpcionesMemoria) {
  const apuntes: Apunte[] = [];
  const previos = new Map<number, number | null>();
  const fijados = new Map<number, number>();
  const configurado = o.topePropioMicroUsd ?? (() => 12_000_000);
  /** Como en la base: el fijado del ciclo solo baja. */
  const fijar = (ciclo: CicloCobro) => {
    const inicio = ciclo.inicio.getTime();
    fijados.set(inicio, Math.min(fijados.get(inicio) ?? configurado(), configurado()));
    return fijados.get(inicio)!;
  };
  let actual: CicloCobro | null = null;
  /** El primero nace con lo pedido; los demás, en cero si alguno anterior está registrado. */
  const nacer = (ciclo: CicloCobro) => {
    const inicio = ciclo.inicio.getTime();
    if (previos.has(inicio)) return;
    const registrado = [...previos].some(([otro, previo]) => otro < inicio && previo !== null);
    const primero = o.gastoPrevio === undefined ? 0 : o.gastoPrevio;
    previos.set(inicio, previos.size === 0 ? primero : registrado ? 0 : null);
  };
  const vigente = (ahora: Date) => {
    actual = actual ? cicloVigente(actual, ahora, o.diaDeCiclo()) : primerCiclo(ahora, o.diaDeCiclo());
    nacer(actual);
    fijar(actual);
    return actual;
  };
  const previoDe = (ciclo: CicloCobro) => previos.get(ciclo.inicio.getTime()) ?? null;
  const dudoso = (ahora: Date) => suma(apuntes.filter((a) => esDudosa(a) && dia(a.cuando) === dia(ahora)));
  const total = (ciclo: CicloCobro) =>
    (previoDe(ciclo) ?? 0) + suma(apuntes.filter((a) => a.ciclo === ciclo.inicio.getTime()));

  const delPropio = (ciclo: CicloCobro) =>
    suma(apuntes.filter((a) => a.ciclo === ciclo.inicio.getTime() && a.clase === "propio"));
  const propioDetenido = (ciclo: CicloCobro, peor: number) => {
    const topes = { configurado: configurado(), delCiclo: fijar(ciclo), topeDelCiclo: o.topeMicroUsd };
    return detenidoLoPropio(topes, delPropio(ciclo), peor);
  };

  const negadaPor = (ciclo: CicloCobro, ahora: Date, modo: ModoContador, peorCaso: number, clase: ClaseDeGasto) => {
    if (ahora < ciclo.inicio) return "reloj_atrasado";
    if (previoDe(ciclo) === null) return "sin_gasto_previo";
    if (total(ciclo) + peorCaso > o.topeMicroUsd) return "tope";
    const detenido = clase === "propio" ? propioDetenido(ciclo, peorCaso) : null;
    if (detenido) return detenido;
    return modo === "normal" && frenado(dudoso(ahora), o.limiteDudosoMicroUsd) ? "freno" : null;
  };

  const reservar = (modo: ModoContador, peorCaso: number, clase: ClaseDeGasto): Reserva | Negativa => {
    const ahora = o.ahora();
    const ciclo = vigente(ahora);
    const negada = modo === "retiro" ? null : negadaPor(ciclo, ahora, modo, peorCaso, clase);
    if (negada) return negada;
    const base = { modo, ciclo: ciclo.inicio.getTime(), cuando: ahora, peorCaso, clase };
    const apunte: Apunte = { ...base, estado: "abierta" };
    apuntes.push(apunte);
    return reservaDe(apunte);
  };

  const para = (modo: ModoContador): ContadorDeModo => {
    let negada: Negativa | null = null;
    return {
      reservar: async (peorCaso, clase) => {
        const r = reservar(modo, peorCaso, clase);
        negada = typeof r === "string" ? r : null;
        return typeof r === "string" ? null : r;
      },
      negadaPor: () => negada,
    };
  };

  const contador: ContadorCiclo = {
    para,
    dudosoDelDia: async (ahora) => dudoso(ahora),
    previoDelCiclo: async (ahora) => previoDe(vigente(ahora)),
    cicloDeCobro: async (ahora) => vigente(ahora),
    topeAgotado: async (ahora) => total(vigente(ahora)) >= o.topeMicroUsd,
  };
  const registrarPrevio = (micro: number) => void previos.set(vigente(o.ahora()).inicio.getTime(), micro);
  return { contador, apuntes, registrarPrevio, dudoso: (fecha: Date = o.ahora()) => dudoso(fecha), total: () => total(vigente(o.ahora())) };
}
