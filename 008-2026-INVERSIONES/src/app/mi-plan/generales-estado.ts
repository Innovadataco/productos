/** El estado de las reglas generales (mínimo, excepciones, «sin tope»): un gancho que usa el formulario solo o el plan completo. */
import { useRef, useState } from "react";
import type { Excepcion } from "./Excepciones";
import type { GeneralesFormulario } from "./tipos";

export interface ControlGenerales {
  readonly minimo: string;
  readonly excepciones: readonly Excepcion[];
  readonly sinTope: boolean;
  readonly setMinimo: (minimo: string) => void;
  readonly setSinTope: (sinTope: boolean) => void;
  readonly editar: (clave: number, texto: string) => void;
  readonly quitar: (clave: number) => void;
  readonly agregar: () => void;
}

export function useGenerales(g: GeneralesFormulario): ControlGenerales {
  const siguiente = useRef(g.excepciones.length);
  const [minimo, setMinimo] = useState(g.minimo);
  const [excepciones, setExcepciones] = useState<readonly Excepcion[]>(() => g.excepciones.map((texto, clave) => ({ clave, texto })));
  const [sinTope, setSinTope] = useState(g.sinTopeDePeso);
  return {
    minimo,
    excepciones,
    sinTope,
    setMinimo,
    setSinTope,
    editar: (clave, texto) => setExcepciones((es) => es.map((x) => (x.clave === clave ? { ...x, texto } : x))),
    quitar: (clave) => setExcepciones((es) => es.filter((e) => e.clave !== clave)),
    agregar: () => setExcepciones((es) => [...es, { clave: siguiente.current++, texto: "" }]),
  };
}

/** Los generales sin nada escrito: sin mínimo, sin excepciones y sin «sin tope». */
export const sinGenerales = (c: Pick<ControlGenerales, "minimo" | "excepciones" | "sinTope">): boolean => c.minimo.trim() === "" && !c.sinTope && c.excepciones.every((e) => e.texto.trim() === "");
