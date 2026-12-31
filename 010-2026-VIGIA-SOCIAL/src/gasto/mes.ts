/** Límites del mes en UTC: funciones puras. */

function inicioDeMes(fecha: Date, desplazamiento: number): Date {
  if (Number.isNaN(fecha.getTime())) throw new RangeError("Fecha inválida");
  // `Date.UTC` pasa de año solo cuando el mes llega a 12.
  return new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth() + desplazamiento, 1));
}

export function inicioDelMesUtc(fecha: Date): Date {
  return inicioDeMes(fecha, 0);
}

export function inicioDelMesSiguienteUtc(fecha: Date): Date {
  return inicioDeMes(fecha, 1);
}
