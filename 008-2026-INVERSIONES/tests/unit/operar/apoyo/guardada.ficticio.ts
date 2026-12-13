import { TEXTOS_SENALES } from "@/app/operar/decision/textos-senales";
// Ayuda de las pruebas DOM de D-038 R6b (no es una prueba): la simulación guardada y la línea de condiciones, con valores inventados.
import { aVistaDecision } from "@/app/operar/decision/vista";
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";
import type { SimulacionGuardadaVista, VistaDueno, VistaFamilia } from "@/app/operar/tipos-simulador";
import { compra } from "../decision/apoyo/calculos.ficticio";

export const NUMERO_FICTICIO = "SIM-000123";
export const GUARDADA_FICTICIA: SimulacionGuardadaVista = { numero: NUMERO_FICTICIO, fecha: "04-dic-2027 15:26 COT", fechaHora: "2027-12-04T15:26:00-05:00" };
export const CONDICIONES_FICTICIAS = "FICTICIA-A · comprar 3 · límite $ 4.613,27 · precio usado $ 2.345,50 (Yahoo, 10:42)";
export const NO_SE_GUARDO_TEXTO = "La simulación no se guardó. Intente de nuevo.";
/** D-038 R8 · B1: el texto cuando NO se sabe si se guardó (el cliente y el servidor usan el mismo). */
export const NO_CONFIRMADO_TEXTO = "No se pudo confirmar si la simulación se guardó. Si la repite, quedará con otro número.";
/** D-038 R8 · B2-bis: el resultado pasa del tamaño que se puede guardar; repetirla no cambia nada. */
export const NO_SE_GUARDO_TAMANO_TEXTO = "La simulación no se guardó: su resultado pasa del tamaño que se puede guardar. Repetirla no cambia nada; avise con la especie que simuló.";
export const INSTANTE_FICTICIO = "2027-12-04T15:42:00.000Z";

const HUELLA = "11".repeat(32);

/** Una vista mínima de la respuesta del servidor; `condiciones` solo si se pide (el dueño la trae, la familia no). */
export const vistaFicticia = (extra: Partial<VistaFamilia> = {}): VistaFamilia => ({
  especies: [{ nemotecnico: "FICTICIA-A", operada: true, cantidadAntes: "1.237", cantidadDespues: "1.240", pesoAntes: "20,00 %", pesoDespues: "30,00 %" }],
  valorOrden: "$ 13.839,81", comision: { fuente: "TARIFA", valor: "$ 49,95", texto: "calculada con su tarifa" },
  cajaAntes: "$ 37.911,47", cajaDespues: "$ 24.021,70", cajaFuente: "Caja certificada.", valorAccionesAntes: "$ 5.711.154", valorAccionesDespues: "$ 5.725.004",
  reglas: [], avisos: [], notas: [],
  analisis: { filas: [], escenarios: [], partida: [], notaCaja: "Nota.", paraRevisar: [], aparecen: [], desaparecen: [], frases: [], rotulo: "Rótulo.", huellaCambios: HUELLA, puedeExplicar: false },
  ...extra,
});

/** D-039 fase 2 · la vista REAL del dueño: exactamente las claves de `VistaDueno` (ni caja, ni pesos, ni análisis, ni vista práctica) y una `decision` de `aVistaDecision`. */
export const vistaDuenoFicticia = (decision: VistaDueno["decision"] = aVistaDecision(compra(), null)): VistaDueno => ({
  tipo: "DUENO",
  especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1.237", cantidadDespues: "1.240" }],
  valorOrden: "$ 13.839,81",
  comision: { fuente: "TARIFA", valor: "$ 49,95", texto: TEXTOS_SENALES.COMISION_TARIFA },
  notas: [],
  decision,
  condiciones: CONDICIONES_FICTICIAS,
});

/** E2' · contrato §1: las señales van AL LADO de la vista, y la clave nunca falta en el dueño (`null` si se degradaron). */
export const respuestaDueno = (guardada: unknown = GUARDADA_FICTICIA, vista: VistaDueno = vistaDuenoFicticia(), senales: SenalesDueno | null = null) => ({ ok: true, vista, senales, guardada });
export const respuestaFamilia = () => ({ ok: true, vista: vistaFicticia() });
