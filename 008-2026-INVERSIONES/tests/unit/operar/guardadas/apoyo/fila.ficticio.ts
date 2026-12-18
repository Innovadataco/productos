// Datos inventados (.ficticio.) para las pruebas de la simulación guardada: especie FICTICIA-A, fechas de 2027.
import type { EntradasGuardadas, PrecioUsado, ResultadoGuardado, VersionesGuardadas } from "@/operar/guardadas/tipos";

export const MOTOR = "0123456789abcdef0123456789abcdef01234567";

export const entradasFicticias = (saldo: string | null = null): EntradasGuardadas => ({
  instrumentoId: "ficticia-a",
  nemotecnico: "FICTICIA-A",
  lado: "COMPRAR",
  cantidad: "100",
  precioLimite: "1500.500000",
  comisionista: "TRII",
  saldo,
  precioActual: "1499.000000",
  punta: { estado: "IGNORADA", motivo: "NO_VALIDA" },
  recibidas: { instrumentoId: "ficticia-a", lado: "COMPRAR", cantidad: "100", precioLimite: "1.500,5", comisionista: "TRII", saldoComisionista: saldo === null ? "" : "7.777.770", precioActual: "1.499" },
});

export const precioFicticio = (): PrecioUsado => ({
  fuente: "ESCRITO_TRII",
  precio: "1499.000000",
  instanteBarra: null,
  fechaCierre: null,
  traidoEn: null,
  origenYahoo: null,
  avisoYahoo: "YAHOO_NO_ENCONTRADO",
});

export const versionesFicticias = (saldo: string | null = null): VersionesGuardadas => {
  const base = {
    instanteCalculo: "2027-03-02T15:26:40.000Z",
    hoy: "2027-03-02",
    cierre: { fecha: "2027-03-01", fuente: "YAHOO", traidoEn: "2027-03-01T23:00:00.000Z" },
    tarifaCompra: { version: 3, comisionista: "TRII" as const, vigenteDesde: "2027-01-01" },
    tarifaVenta: { version: 4, comisionista: "TRII" as const, vigenteDesde: "2027-01-01" },
    plan: { id: "plan-ficticio-1", version: 2, vigenteDesde: "2027-02-01" },
    veredicto: "veredicto-v3",
    puntos: "puntos-v1",
    motor: MOTOR,
    reproduccion: { semilla: 46133, trayectorias: 2000 },
  };
  return saldo === null ? { ...base, fuenteCaja: "AV", certificacionId: "cert-ficticia-1", fechaCorte: "2027-02-27" } : { ...base, fuenteCaja: "ESCRITA" };
};

export const resultadoFicticio = (): ResultadoGuardado => ({
  practica: { titulo: "Resultado ficticio", lineas: ["uno", "dos"] },
  tecnica: { total: "150050.000000", renglones: [{ clave: "a", valor: "1" }] },
  decisionEnviada: true,
  decisionNoEnviada: null,
  degradadas: [],
});

export const partesFicticias = (saldo: string | null = null) => ({
  entradas: entradasFicticias(saldo),
  precio: precioFicticio(),
  versiones: versionesFicticias(saldo),
  resultado: resultadoFicticio(),
});

// E2' · las señales del dueño de la fila (ocho señales sin color desde E3b (b) · B4, datos inventados; la 8, `escenarios`, sin dato por «OCUPADO»). E3' T5a: las que tienen umbral (1, 2, 5 y 7) van SIN fila de umbrales (SIN_UMBRALES, umbral null), como `versionesDeDueno` sin `umbrales`: lo que `copiarResultadoDueno` recibe en `senales`.
import { copiarSenalesDueno, type SenalesDueno } from "@/operar/guardadas/dto-dueno";

export const senalesDuenoFicticias = (): SenalesDueno =>
  copiarSenalesDueno({
    lista: [
      { clave: "dividendo", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
      { clave: "comision", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
      { clave: "no-perder", estado: "INFORMATIVA", color: "NEUTRO", valor: { precio: "2207", distanciaPct: "0.3000" }, umbral: null, motivoSinDato: null },
      { clave: "ganancia-real", estado: "INFORMATIVA", color: "NEUTRO", valor: { aplica: false, nota: "NO_APLICA_EN_COMPRA" }, umbral: null, motivoSinDato: null },
      { clave: "historia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
      { clave: "tendencia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "HISTORIA_INSUFICIENTE" },
      { clave: "puntas", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
      { clave: "escenarios", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "OCUPADO" },
    ],
    historia: { usados: 0, noVerificados: 0 },
  } as never);
