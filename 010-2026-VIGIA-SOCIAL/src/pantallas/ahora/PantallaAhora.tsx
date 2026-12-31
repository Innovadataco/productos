"use client";

import { useRef, useState } from "react";
import type { OpcionAgente, PropsPantallaAhora } from "../contrato/ahora";
import { BarraDePartes, PARTES } from "./BarraDePartes";
import { CampoPregunta } from "./CampoPregunta";
import { LoQueDice } from "./LoQueDice";
import { Opciones } from "./Opciones";
import { normalizarPregunta } from "./pregunta";
import { REINTENTAR, TITULO } from "./textos";
import { calcularVista } from "./vista";
import estilos from "./ahora.module.css";

export function PantallaAhora({ estado, onPreguntar, onReintentar, onCambiarParte }: PropsPantallaAhora) {
  const dice = useRef<HTMLDivElement>(null);
  const vista = calcularVista(estado);
  const [escrito, setEscrito] = useState("");

  const elegir = (opcion: OpcionAgente) => {
    if (vista.ocupado) return;
    onPreguntar({ origen: "opcion", opcionId: opcion.id, texto: opcion.texto });
    dice.current?.focus();
  };

  // El botón desaparece al reintentar: el foco pasa a lo que dice el agente. Sin probar hasta jsdom (R12).
  const reintentar = () => {
    onReintentar();
    dice.current?.focus();
  };

  const enviar = () => {
    const texto = normalizarPregunta(escrito);
    if (vista.ocupado || texto === null) return;
    onPreguntar({ origen: "escrita", texto });
    setEscrito("");
  };

  return (
    <main className={estilos.pantalla} data-nivel={vista.nivel ?? undefined}>
      {/* Aquí irá el lienzo de la esfera, que recibe el estado calma, alerta o pensando de la vista. */}
      <div className={estilos.columna}>
        <h1 className={estilos.titulo}>{TITULO}</h1>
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
    </main>
  );
}
