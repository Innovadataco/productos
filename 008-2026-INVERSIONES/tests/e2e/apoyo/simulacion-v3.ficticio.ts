/**
 * D-039 fase 2 (E1) · una simulación guardada v3 (veredicto-v3, la de la fase 1) con datos INVENTADOS, lista para insertar con Prisma en la base e2e para un `usuarioId`: la fila del
 * dueño ANTES de que dejara de guardar el portafolio, la caja y el análisis. Trae TODAS las claves de `CLAVES_DEL_PORTAFOLIO` (src/operar/guardadas/claves-del-portafolio.ts): la caja
 * (antes, después, fuente, valor de las acciones y avisos), 2 especies con peso, las tres notas de la caja y de la valoración, `analisis`, `practica` y las versiones de la caja del
 * AV (`fuenteCaja` «AV», `certificacionId`, `fechaCorte`). Es la contrapartida de simulacion-vieja.ficticio.ts (la v2, con las claves del plan). El formato sigue siendo
 * `simulacion-guardada-v1`; la huella se calcula con la misma cuenta de src/operar/guardadas/huella.ts (sha256 del JSON canónico de {formato, entradas, precio, versiones}, con el
 * canónico de src/ia/hash.ts) y la prueba unitaria tests/unit/operar/guardadas/claves-del-portafolio.test.ts la compara con la función real. Nada real: especies, cifras y textos inventados.
 * Uso (en un e2e): `await baseE2E().simulacionGuardada.create({ data: simulacionV3Ficticia(usuarioId) })`.
 */
import { jsonCanonico, sha256Hex } from "../../../src/ia/hash";

export const FORMATO_V3 = "simulacion-guardada-v1";
export const VERSION_VEREDICTO_V3 = "veredicto-v3";

const MOTOR_FICTICIO = "0123456789abcdef0123456789abcdef01234567";

const entradas = {
  instrumentoId: "ficticia-v3-a",
  nemotecnico: "FICTICIA-V3A",
  lado: "COMPRAR",
  cantidad: "50",
  precioLimite: "2200.250000",
  comisionista: "TRII",
  saldo: null,
  precioActual: "2199.000000",
  punta: null,
  recibidas: { instrumentoId: "ficticia-v3-a", lado: "COMPRAR", cantidad: "50", precioLimite: "2.200,25", comisionista: "TRII", saldoComisionista: "", precioActual: "2.199" },
} as const;

const precio = { fuente: "ESCRITO_TRII", precio: "2199.000000", instanteBarra: null, fechaCierre: null, traidoEn: null, origenYahoo: null, avisoYahoo: "YAHOO_NO_ENCONTRADO" } as const;

const versiones = {
  instanteCalculo: "2027-04-06T15:26:40.000Z",
  hoy: "2027-04-06",
  cierre: { fecha: "2027-04-05", fuente: "YAHOO", traidoEn: "2027-04-05T23:00:00.000Z" },
  tarifaCompra: { version: 3, comisionista: "TRII", vigenteDesde: "2027-01-01" },
  tarifaVenta: { version: 4, comisionista: "TRII", vigenteDesde: "2027-01-01" },
  plan: null,
  veredicto: VERSION_VEREDICTO_V3,
  puntos: "puntos-v1",
  motor: MOTOR_FICTICIO,
  reproduccion: { semilla: 52211, trayectorias: 2000 },
  fuenteCaja: "AV",
  certificacionId: "cert-ficticia-v3",
  fechaCorte: "2027-04-02",
} as const;

/** Lo que guardaba la v3: la vista práctica, la técnica con la caja, las 2 especies con peso, el análisis y las notas, y la decisión sin plan. */
const resultado = {
  practica: {
    titulo: "Comprar 50 FICTICIA-V3A a $ 2.200,25",
    datos: { fuentes: { lineas: ["Cierre del 5-abr-2027"] } },
    dondeMirar: { titulo: "Dónde mirar", items: [], mas: null, vacio: "Ninguna medida cambia de nivel con esta operación" },
  },
  tecnica: {
    especies: [
      { nemotecnico: "FICTICIA-V3A", operada: true, cantidadAntes: "100", cantidadDespues: "150", pesoAntes: "40,00 %", pesoDespues: "52,10 %" },
      { nemotecnico: "FICTICIA-V3B", operada: false, cantidadAntes: "80", cantidadDespues: "80", pesoAntes: "60,00 %", pesoDespues: "47,90 %" },
    ],
    valorOrden: "$ 110.013",
    comision: { fuente: "TARIFA", valor: "$ 330", texto: "Comisión de la tarifa vigente" },
    cajaAntes: "$ 900.000",
    cajaDespues: "$ 789.657",
    cajaFuente: "Caja certificada al 2-abr-2027",
    valorAccionesAntes: "$ 1.500.000",
    valorAccionesDespues: "$ 1.610.013",
    avisos: ["Aviso ficticio de la caja"],
    // Las tres notas que nombran la caja o la valoración (en la vida real salen dos de ellas; la fila ficticia trae las tres para ser el control positivo de todas).
    notas: [
      "Es el precio de la especie operada; las demás se valoran a su último cierre y la caja se mueve al precio límite de la orden.",
      "Las acciones se valoran a su último cierre; la caja se mueve al precio límite de la orden.",
      "La caja de después no incluye comisión: sin historia de ese lado no se estima.",
    ],
    analisis: { frases: ["Frase ficticia del análisis de la v3."] },
    decision: {
      cifras: [{ clave: "paga", texto: "Paga $ 110.343" }],
      secciones: [{ clave: "equilibrio", titulo: "Equilibrio", filas: [{ rotulo: "Equilibrio", texto: "$ 2.207 por acción" }] }],
      tick: null,
    },
  },
  decisionEnviada: true,
  decisionNoEnviada: null,
  degradadas: [],
} as const;

/** La huella de la fila v3: la misma cuenta de src/operar/guardadas/huella.ts (la prueba unitaria las compara). */
export const HUELLA_V3: string = sha256Hex(jsonCanonico({ formato: FORMATO_V3, entradas, precio, versiones }));

export interface SimulacionV3Ficticia {
  readonly usuarioId: string;
  readonly instrumentoId: string;
  readonly nemotecnico: string;
  readonly lado: string;
  readonly cantidad: bigint;
  readonly precioLimite: string;
  readonly comisionista: string;
  readonly saldo: null;
  readonly fuentePrecio: string;
  readonly precioUsado: string;
  readonly semilla: number;
  readonly trayectorias: number;
  readonly huella: string;
  readonly formato: string;
  readonly entradas: typeof entradas;
  readonly precio: typeof precio;
  readonly versiones: typeof versiones;
  readonly resultado: typeof resultado;
}

/** Los datos de la fila (sin `numero` ni `creadaEn`, que pone la base). `instrumentoId` es texto sin llave: no necesita una especie real. */
export function simulacionV3Ficticia(usuarioId: string): SimulacionV3Ficticia {
  return {
    usuarioId,
    instrumentoId: entradas.instrumentoId,
    nemotecnico: entradas.nemotecnico,
    lado: entradas.lado,
    cantidad: 50n,
    precioLimite: entradas.precioLimite,
    comisionista: entradas.comisionista,
    saldo: null,
    fuentePrecio: precio.fuente,
    precioUsado: precio.precio,
    semilla: versiones.reproduccion.semilla,
    trayectorias: versiones.reproduccion.trayectorias,
    huella: HUELLA_V3,
    formato: FORMATO_V3,
    entradas,
    precio,
    versiones,
    resultado,
  };
}
