/**
 * ¿Es una moneda que el formulario de decretos ofrece (COP o USD)? La misma lista que el CSV y la base (`esMonedaDecreto`): ni «EUR» ni un
 * valor vacío (un control manipulado) entran al estado del formulario. Puro: sin base ni servidor.
 */
import { esMonedaDecreto } from "../../../datos-oficiales/decretos/moneda";
import type { MonedaEditable } from "./tipos-decretos";

export const esMonedaEditable = (valor: unknown): valor is MonedaEditable => esMonedaDecreto(valor);
