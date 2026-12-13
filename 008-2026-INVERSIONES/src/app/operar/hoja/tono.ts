/**
 * La clase de color de un tono en la pantalla de la hoja (H10), en un solo lugar: verde para ganancia, rojo para pérdida y nada para lo neutro (el color
 * solo con significado). `conTono` la suma a una clase base con el espacio que haga falta.
 */
import type { Tono } from "./tipos-vista";

export const claseDeTono = (t: Tono): string => (t === "gain" ? "hoja-tono-gain" : t === "loss" ? "hoja-tono-loss" : "");
export const conTono = (base: string, t: Tono): string => [base, claseDeTono(t)].filter((c) => c !== "").join(" ");
