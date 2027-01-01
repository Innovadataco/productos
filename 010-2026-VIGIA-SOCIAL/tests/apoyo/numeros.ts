/**
 * Números que no son de nadie: el prefijo +999 no está asignado a ningún país. Solo las pruebas admiten su forma,
 * inyectando esta regla donde la app usa la de Colombia.
 */
import type { ReglaDeNumero } from "@/avisos/numero";

export const REGLA_DE_PRUEBA: ReglaDeNumero = { prefijo: "+999", nacional: /^000[0-9]{7}$/ };

export const nacionalDePrueba = (n: number): string => ["000", String(n).padStart(7, "0")].join("");
export const numeroDePrueba = (n: number): string => `${REGLA_DE_PRUEBA.prefijo}${nacionalDePrueba(n)}`;
