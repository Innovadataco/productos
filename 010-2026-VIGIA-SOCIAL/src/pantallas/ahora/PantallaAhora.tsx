"use client";

import { useRef } from "react";
import type { PropsPantallaAhora } from "../contrato/ahora";
import { Esfera } from "../esfera/Esfera";
import { useAcciones } from "./acciones";
import { useAnuncio } from "./anuncio";
import { BarraDePartes, PARTES } from "./BarraDePartes";
import { CampoPregunta } from "./CampoPregunta";
import { GuardaFoco } from "./GuardaFoco";
import { LoQueDice } from "./LoQueDice";
import { Opciones } from "./Opciones";
import { REINTENTAR, TITULO } from "./textos";
import { calcularVista } from "./vista";
import estilos from "./ahora.module.css";

export function PantallaAhora(props: PropsPantallaAhora) {
  const { estado, onCambiarParte } = props;
  const dice = useRef<HTMLDivElement>(null);
  const vista = calcularVista(estado);
  const anuncio = useAnuncio(estado, vista);
  const entorno = { ocupado: vista.ocupado, dice, alReintentar: anuncio.olvidar };
  const { escrito, setEscrito, elegir, reintentar, enviar } = useAcciones(props, entorno);

  return (
    <main className={estilos.pantalla} data-nivel={vista.nivel ?? undefined}>
      <Esfera estado={vista.esfera} />
      <GuardaFoco className={estilos.columna} destino={dice}>
        <h1 className={estilos.titulo}>{TITULO}</h1>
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
          {vista.conDatos && (
            <CampoPregunta valor={escrito} ocupado={vista.ocupado} onCambiar={setEscrito} onEnviar={enviar} />
          )}
          <BarraDePartes partes={PARTES} actual="ahora" onCambiar={onCambiarParte} />
        </div>
      </GuardaFoco>
    </main>
  );
}
