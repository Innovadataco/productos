// Precarga del hijo de las pruebas del exportador de historia (NODE_OPTIONS=--import <esta ruta>): el mismo bloqueo de red que en
// proceso, antes de que cargue el guion. Además acorta las esperas largas (> 10 s: los reintentos de 30 s, 60 s y 5 min) para que
// un pedido bloqueado termine en segundos; la pausa fija de 10 s y el plazo de 10 s del pedido quedan como están.
import { bloquearRed } from "./sin-red.mjs";

bloquearRed();

const setTimeoutReal = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...resto) => setTimeoutReal(f, typeof ms === "number" && ms > 10_000 ? 1 : ms, ...resto);
