/**
 * De qué es cada reserva. El 5a va a poner un tope aparte para lo propio y pedirá saberlo: el único sitio que
 * habrá que cambiar es donde se arma `ContadorDe`, en `leer-cliente.ts`.
 */
import type { ContadorGasto } from "@/x/contador";

export type Concepto = "menciones" | "propio";

export type ContadorDe = (concepto: Concepto) => ContadorGasto;
