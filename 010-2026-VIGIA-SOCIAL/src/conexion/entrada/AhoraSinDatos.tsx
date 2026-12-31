"use client";

/** «Ahora» antes de tener menciones. Aquí se ponen las funciones, que una página del servidor no puede pasar. */
import { PantallaAhora } from "../../pantallas/ahora/PantallaAhora";

const nada = () => undefined;

export function AhoraSinDatos() {
  return (
    <PantallaAhora
      estado={{ tipo: "sin_datos", lectura: { tipo: "sin_conectar", ultima: null } }}
      onPreguntar={nada}
      onReintentar={nada}
      onCambiarParte={nada}
    />
  );
}
