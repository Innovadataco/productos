"use client";

/** «Ahora» con datos de verdad. Lo primero llega del servidor en `inicial`; después se actualiza sola. */
import { useEffect, useState, useSyncExternalStore } from "react";
import { PantallaAhora } from "../../pantallas/ahora/PantallaAhora";
import { SesionCerrada } from "../../pantallas/ahora/SesionCerrada";
import type { PuertosAhora } from "./controlador";
import { crearControladorAhora } from "./controlador";
import type { CargaAhora } from "./cuerpos";
import { crearServicioAhora } from "./servicio";
import { crearVentana } from "./ventana";
import { crearReloj } from "../entrada/reloj";
import { crearVisibilidad } from "../entrada/visibilidad";

const sinAvisos = () => () => undefined;
const RELOJ_DEL_SERVIDOR = { ahora: () => 0, programar: () => () => undefined };

/** En el servidor solo se pinta: nada se pide hasta montar en el navegador. */
function puertosDeAqui(): PuertosAhora {
  const servicio = crearServicioAhora();
  if (typeof window === "undefined") {
    return { servicio, reloj: RELOJ_DEL_SERVIDOR, visibilidad: { visible: () => false, alCambiar: sinAvisos }, ventana: { alVolverLaRed: sinAvisos, alRestaurar: sinAvisos, alCongelar: sinAvisos, abiertaHace: () => 0, avisarSalida: () => undefined, alSalirEnOtra: sinAvisos } };
  }
  return { servicio, reloj: crearReloj(window), visibilidad: crearVisibilidad(window, document), ventana: crearVentana(window) };
}

/** La raíz decide qué entrada toca, y dice si la sesión se cerró por inactividad. */
const irAInicio = () => window.location.replace("/");
const nada = () => undefined;

interface Props {
  /** `null`: el servidor no pudo leer. */
  readonly inicial: CargaAhora | null;
  /** Estas dos solo las cambian las pruebas: una página del servidor no puede pasar funciones. */
  readonly puertos?: () => PuertosAhora;
  readonly alQuedarFuera?: () => void;
}

export function AhoraConectada({ inicial, puertos = puertosDeAqui, alQuedarFuera = irAInicio }: Props) {
  const [control] = useState(() => crearControladorAhora(puertos(), inicial));
  const situacion = useSyncExternalStore(control.escuchar, control.situacion, control.situacion);
  const fuera = situacion.tipo === "fuera";

  useEffect(() => control.iniciar(), [control]);
  // Corre con los datos ya fuera de la página: ni al volver atrás quedan a la vista.
  useEffect(() => {
    if (fuera) alQuedarFuera();
  }, [fuera, alQuedarFuera]);

  if (situacion.tipo === "fuera") return <SesionCerrada />;
  return (
    <PantallaAhora
      estado={situacion.estado}
      onPreguntar={control.preguntar}
      onReintentar={control.reintentar}
      onCambiarParte={nada}
      salida={{ onSalir: control.salir, saliendo: situacion.saliendo, fallo: situacion.noSalio }}
    />
  );
}
