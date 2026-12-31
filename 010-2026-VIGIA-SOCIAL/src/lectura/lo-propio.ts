/**
 * Lo propio tiene un tope aparte: al negarlo, las menciones siguen. El ciclo solo entrega su contador como quien
 * reserva, así que aquí se envuelve para saber por qué se negó.
 */
import type { ContadorCiclo, ContadorDeModo, Negativa } from "@/gasto/ciclo";
import type { DetenidoPropio } from "@/gasto/tope-propio";

const esDeLoPropio = (n: Negativa | null): n is DetenidoPropio => n === "tope_propio" || n === "tope_propio_mal_puesto";

export function vigilarLoPropio(base: ContadorCiclo) {
  let detenido: DetenidoPropio | null = null;
  const para: ContadorCiclo["para"] = (modo): ContadorDeModo => {
    const contador = base.para(modo);
    return {
      negadaPor: () => contador.negadaPor(),
      reservar: async (peorCaso, clase) => {
        const reserva = await contador.reservar(peorCaso, clase);
        const negada = reserva === null ? contador.negadaPor() : null;
        if (esDeLoPropio(negada)) detenido = negada;
        return reserva;
      },
    };
  };
  return { contador: { ...base, para }, detenido: () => detenido };
}
