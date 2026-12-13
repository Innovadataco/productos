/**
 * El armador del paquete de SIMULACION que usa POST /api/operar/explicar, detrás de un solo punto de entrada (así la ruta y
 * sus pruebas lo cambian por uno doble). Recibe SOLO `{cambios, nombres, vigencias, hoy}`: los cambios de puntos que el servidor
 * recalculó (nunca lo que mande el cliente), los nombres de las especies y las vigencias del plan, y devuelve el paquete (con solo los puntos presentes en el después), o null si
 * no queda ninguno que explicar. El armador real es `src/ia/hechos/simulacion.ts`.
 */
export { armarSimulacion, type EntradaArmadorSimulacion } from "@/ia/hechos/simulacion";
