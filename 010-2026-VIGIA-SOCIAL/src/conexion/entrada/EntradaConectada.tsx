"use client";

/** La entrada con los puertos de verdad. Lo que sabe el servidor llega en `inicio` y `equipo`. */
import { useEffect, useState } from "react";
import type { Equipo } from "../../pantallas/entrada/contrato";
import { PantallaEntrada } from "../../pantallas/entrada/PantallaEntrada";
import type { Inicio, LlavesDelEquipo, Puertos } from "../../pantallas/entrada/puertos";
import { useEntrada } from "../../pantallas/entrada/useEntrada";
import { crearNavegacion, recargarSiLlegaOtroEnlace, type Ventana } from "./enlace";
import { crearReloj, type VentanaDelReloj } from "./reloj";
import { crearServicioHttp } from "./servicio-http";
import { crearVisibilidad, type DocumentoVisible, type VentanaQueVuelve } from "./visibilidad";

/** Sin llaves todavía: ningún toque abre nada. Se cambia por `import { crearLlaves } from "./llaves-navegador";`. */
const crearLlaves = (): LlavesDelEquipo => {
  const noHay = async () => ({ ok: false, error: "NotSupportedError" }) as const;
  return { disponibles: () => false, registrar: noHay, entrar: noHay };
};

export interface Navegador {
  readonly ventana: Ventana & VentanaDelReloj & VentanaQueVuelve;
  readonly documento: DocumentoVisible;
}

const esteNavegador = (): Navegador => ({ ventana: window, documento: document });

function armar({ ventana, documento }: Navegador, llaves: LlavesDelEquipo): Puertos {
  return {
    servicio: crearServicioHttp(),
    llaves,
    navegacion: crearNavegacion(ventana),
    reloj: crearReloj(ventana),
    visibilidad: crearVisibilidad(ventana, documento),
  };
}

interface Props {
  readonly inicio: Inicio;
  readonly equipo: Equipo;
  /** Estas dos solo las cambian las pruebas: una página del servidor no puede pasar funciones. */
  readonly crearLlaves?: () => LlavesDelEquipo;
  readonly navegador?: () => Navegador;
}

export function EntradaConectada({ inicio, equipo, crearLlaves: llaves = crearLlaves, navegador = esteNavegador }: Props) {
  // En el servidor no hay `window`. Allí los puertos no se usan: nada corre hasta montar en el navegador.
  const [armado] = useState(() => {
    if (typeof window === "undefined") return { puertos: {} as Puertos, ventana: null };
    const este = navegador();
    return { puertos: armar(este, llaves()), ventana: este.ventana };
  });
  const { estado, acciones } = useEntrada({ puertos: armado.puertos, inicio, equipo });

  useEffect(() => {
    if (inicio.pagina !== "primera_vez" || !armado.ventana) return;
    return recargarSiLlegaOtroEnlace(armado.ventana);
  }, [inicio.pagina, armado]);

  return <PantallaEntrada estado={estado} equipo={equipo} {...acciones} />;
}
