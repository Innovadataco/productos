// Instantes relativos al reloj REAL, redondeados al minuto (precio_intradia exige el minuto exacto). Sirven para las filas que una
// prueba necesita «recientes» frente al now() de la base: una fecha literal deja de ser reciente pasados 60 días y la prueba caduca.
const MINUTO_MS = 60_000;

/** El minuto del reloj real de hace `n` minutos (n entero), con segundos y milisegundos en cero. */
export const haceMinutos = (n: number): Date => new Date(Math.floor(Date.now() / MINUTO_MS) * MINUTO_MS - n * MINUTO_MS);
