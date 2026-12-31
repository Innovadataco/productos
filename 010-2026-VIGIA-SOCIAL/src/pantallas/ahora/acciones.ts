/** Lo que pasa al tocar y al enviar, sin dejar que un doble toque llame dos veces. */
import { type RefObject, useEffect, useRef, useState } from "react";
import type { EstadoAhora, OpcionAgente, PropsPantallaAhora } from "../contrato/ahora";
import { normalizarPregunta } from "./pregunta";

/**
 * Deja pasar una sola llamada por estado, aunque el padre tarde en cambiarlo. Dice si la dejó pasar. Si la llamada
 * lanza en el acto, no habrá estado nuevo: se suelta y el error sigue su camino.
 */
function useUnaPorEstado(estado: EstadoAhora) {
  const tomado = useRef(false);
  useEffect(() => {
    tomado.current = false;
  }, [estado]);

  return (llamar: () => void): boolean => {
    if (tomado.current) return false;
    tomado.current = true;
    try {
      llamar();
    } catch (error) {
      tomado.current = false;
      throw error;
    }
    return true;
  };
}

type Props = Pick<PropsPantallaAhora, "estado" | "onPreguntar" | "onReintentar">;

interface Entorno {
  readonly ocupado: boolean;
  readonly dice: RefObject<HTMLDivElement | null>;
  readonly alReintentar: () => void;
}

export function useAcciones(props: Props, { ocupado, dice, alReintentar }: Entorno) {
  const { estado, onPreguntar, onReintentar } = props;
  const unaVez = useUnaPorEstado(estado);
  const [escrito, setEscrito] = useState("");
  const enfocarDice = () => dice.current?.focus();

  const elegir = ({ id, texto }: OpcionAgente) => {
    if (ocupado) return;
    if (unaVez(() => onPreguntar({ origen: "opcion", opcionId: id, texto }))) enfocarDice();
  };

  // El botón desaparece al reintentar: el foco pasa a lo que dice el agente.
  const reintentar = () => {
    if (!unaVez(onReintentar)) return;
    alReintentar();
    enfocarDice();
  };

  const enviar = () => {
    const texto = normalizarPregunta(escrito);
    if (ocupado || texto === null) return;
    if (unaVez(() => onPreguntar({ origen: "escrita", texto }))) setEscrito("");
  };

  return { escrito, setEscrito, elegir, reintentar, enviar };
}
