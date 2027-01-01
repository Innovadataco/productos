"use client";

import { useRef } from "react";
import type { PropsPantallaAhora } from "../contrato/ahora";
import { BotonPausa, usePausa } from "../esfera/BotonPausa";
import { Esfera } from "../esfera/Esfera";
import { useAcciones } from "./acciones";
import { useAnuncio } from "./anuncio";
import { BarraDePartes, PARTES } from "./BarraDePartes";
import { AvisoDeSalida, BotonSalir, type Salida } from "./BotonSalir";
import { CampoPregunta } from "./CampoPregunta";
import { GuardaFoco } from "./GuardaFoco";
import { LoQueDice } from "./LoQueDice";
import { Opciones } from "./Opciones";
import { REINTENTAR, TITULO } from "./textos";
import { calcularVista } from "./vista";
import estilos from "./ahora.module.css";

interface Props extends PropsPantallaAhora {
  /** Escribir una pregunta propia. En la entrega 1 el servidor la rechaza: por omisión, no se ve. */
  readonly campoLibre?: boolean;
  /** Sin ella no hay botón «Salir». */
  readonly salida?: Salida;
}

export function PantallaAhora({ campoLibre = false, salida, ...props }: Props) {
  const { estado, onCambiarParte } = props;
  const dice = useRef<HTMLDivElement>(null);
  const hueco = useRef<HTMLDivElement>(null);
  const suya = calcularVista(estado);
  // El campo ocupa el sitio de la frase grande.
  const vista = campoLibre && suya.conDatos ? { ...suya, compacto: true } : suya;
  const anuncio = useAnuncio(estado, vista);
  const entorno = { ocupado: vista.ocupado, dice, alReintentar: anuncio.olvidar };
  const { escrito, setEscrito, elegir, reintentar, enviar } = useAcciones(props, entorno);
  const [pausada, setPausada] = usePausa();

  return (
    <main className={estilos.pantalla} data-nivel={vista.nivel ?? undefined}>
      <Esfera estado={vista.esfera} alerta={vista.nivel === "alerta"} vacia={vista.nivel === null} quieta={pausada} hueco={hueco} />
      <header className={estilos.cabecera}>
        <h1 className={estilos.titulo}>{TITULO}</h1>
        {salida && <BotonSalir {...salida} />}
        <BotonPausa pausada={pausada} onCambiar={setPausada} />
      </header>
      {salida && <AvisoDeSalida saliendo={salida.saliendo} fallo={salida.fallo} />}
      {/* El sitio de la esfera: lo que el texto deja libre, y nunca menos de un mínimo. */}
      <div ref={hueco} className={estilos.hueco} data-hueco="" />
      {/* Solo esto se desplaza: la cabecera y la esfera quedan fuera, y nada pasa por debajo de ellas. */}
      <div className={estilos.desplazable} data-desplazable="">
        <GuardaFoco className={estilos.columna} destino={dice}>
          {/* Todo el texto va sobre un fondo opaco: nunca encima de los puntos de la esfera. */}
          <div className={estilos.panel}>
            {/* La única región de estado: está desde el inicio, vacía, y solo cambia su texto. */}
            <p className={estilos.anuncio} role="status">
              {anuncio.texto}
            </p>
            <LoQueDice vista={vista} ref={dice} />
            {vista.reintentar && (
              <button type="button" className={estilos.reintentar} onClick={reintentar}>
                {REINTENTAR}
              </button>
            )}
            <Opciones opciones={vista.opciones} ocupado={vista.ocupado} onElegir={elegir} />
            {campoLibre && vista.conDatos && (
              <CampoPregunta valor={escrito} ocupado={vista.ocupado} onCambiar={setEscrito} onEnviar={enviar} />
            )}
            <BarraDePartes partes={PARTES} actual="ahora" onCambiar={onCambiarParte} />
          </div>
        </GuardaFoco>
      </div>
    </main>
  );
}
