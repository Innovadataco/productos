/**
 * D-039 fase 1 (letra E) · una simulación guardada VIEJA (veredicto-v2) con datos INVENTADOS, lista para insertar con Prisma en la base e2e para un `usuarioId`:
 * la fila que ya existía antes de que el servidor dejara de calcular el plan, el plazo y el veredicto. Trae TODAS las claves del plan (`CLAVES_DEL_PLAN`, en
 * src/operar/guardadas/claves-del-plan.ts) y su huella ya calculada (sha256 del JSON canónico de {formato, entradas, precio, versiones}, con el mismo canónico de
 * src/ia/hash.ts). El formato sigue siendo `simulacion-guardada-v1`: no cambia con la versión del veredicto. La prueba unitaria
 * tests/unit/operar/guardadas/simulacion-vieja.test.ts garantiza que esta fila pasa los validadores de `src`, que su huella es la que recalcularía el sistema y que las claves
 * del plan SÍ están (control positivo del candado «la fila nueva no las trae»). Nada real: especie, cifras y textos inventados.
 * Uso (en un e2e): `await baseE2E().simulacionGuardada.create({ data: simulacionViejaFicticia(usuarioId) })`.
 */
import { jsonCanonico, sha256Hex } from "../../../src/ia/hash";

export const FORMATO_VIEJO = "simulacion-guardada-v1";
export const VERSION_VEREDICTO_VIEJA = "veredicto-v2";

const MOTOR_FICTICIO = "0123456789abcdef0123456789abcdef01234567";

const entradas = {
  instrumentoId: "ficticia-vieja-a",
  nemotecnico: "FICTICIA-VIEJA",
  lado: "COMPRAR",
  cantidad: "100",
  precioLimite: "1500.500000",
  comisionista: "TRII",
  saldo: null,
  precioActual: "1499.000000",
  punta: null,
  recibidas: { instrumentoId: "ficticia-vieja-a", lado: "COMPRAR", cantidad: "100", precioLimite: "1.500,5", comisionista: "TRII", saldoComisionista: "", precioActual: "1.499" },
} as const;

const precio = { fuente: "ESCRITO_TRII", precio: "1499.000000", instanteBarra: null, fechaCierre: null, traidoEn: null, origenYahoo: null, avisoYahoo: "YAHOO_NO_ENCONTRADO" } as const;

const versiones = {
  instanteCalculo: "2027-03-02T15:26:40.000Z",
  hoy: "2027-03-02",
  cierre: { fecha: "2027-03-01", fuente: "YAHOO", traidoEn: "2027-03-01T23:00:00.000Z" },
  tarifaCompra: { version: 3, comisionista: "TRII", vigenteDesde: "2027-01-01" },
  tarifaVenta: { version: 4, comisionista: "TRII", vigenteDesde: "2027-01-01" },
  plan: { id: "plan-ficticio-viejo", version: 2, vigenteDesde: "2027-02-01" },
  veredicto: VERSION_VEREDICTO_VIEJA,
  puntos: "puntos-v1",
  motor: MOTOR_FICTICIO,
  reproduccion: { semilla: 46133, trayectorias: 2000 },
  fuenteCaja: "AV",
  certificacionId: "cert-ficticia-vieja",
  fechaCorte: "2027-02-27",
} as const;

/** Lo que guardaba la v2: la vista práctica con «Su plan dice», la técnica con las reglas y la decisión con el veredicto y la sección del plan. */
const resultado = {
  practica: {
    titulo: "Comprar 100 FICTICIA-VIEJA a $ 1.500,5",
    suPlan: { titulo: "Su plan dice", lineas: ["Mínimo por orden: $ 1.000 (del portafolio)"], alerta: null },
    datos: { fuentes: { lineas: ["Plan vigente desde 1-feb-2027", "Cierre del 1-mar-2027"] } },
    // «Dónde mirar» de la v2: un cambio de regla del plan (REGLA_DISTANCIA) a la vista y la cuenta «y N más» de lo que no cupo (los cambios de regla de «Su plan dice»).
    dondeMirar: {
      titulo: "Dónde mirar",
      items: [{ nivel: "media", importancia: "Importancia media", frase: "El precio límite frente al nivel de la regla de «FICTICIA-VIEJA» queda cerca" }],
      mas: "y 1 más en Ver detalle",
      vacio: null,
    },
  },
  tecnica: {
    total: "150050.000000",
    reglas: [{ id: "regla-ficticia-vieja", texto: "Regla ficticia del plan que toca la orden" }],
    // Las frases del análisis de la v2 traían la del plan.
    analisis: { frases: ["Frase ficticia del análisis.", "Su plan para esta especie: Su regla de FICTICIA-VIEJA dice: comprar si el monto por orden es mayor"] },
    decision: {
      veredicto: { codigo: "SI", linea: "SÍ", corto: "reglas con nivel y mínimo cumplidas", espera: null, motivos: ["Las reglas de su plan que el sistema mide no lo impiden."] },
      cifras: [
        { clave: "costo", rotulo: "Costo total", valor: "$ 150.050" },
        { clave: "equilibrio", rotulo: "Precio para no perder", valor: "$ 1.505" },
        { clave: "plazo", rotulo: "Plazo mínimo", valor: "ninguno hasta 12 m" },
        { clave: "probabilidad", rotulo: "Probabilidad a 3 m", valor: "52 % (umbral: 50 % o más)" },
      ],
      secciones: [
        { clave: "equilibrio", titulo: "Equilibrio", filas: [{ rotulo: "Equilibrio", texto: "$ 1.505 por acción" }] },
        { clave: "probabilidad", titulo: "Probabilidad y plazo", filas: [{ rotulo: "3 meses", texto: "52 %" }] },
        { clave: "dividendo", titulo: "Dividendo", filas: [{ rotulo: null, texto: "No hay decreto de dividendo próximo cargado para esta especie." }] },
        { clave: "plan", titulo: "Su plan", filas: [{ rotulo: "Mínimo por orden", texto: "En regla: la orden no incumple" }] },
      ],
      tick: null,
    },
  },
  decisionEnviada: true,
  decisionNoEnviada: null,
  degradadas: [],
} as const;

/** La huella de la fila vieja: la misma cuenta de src/operar/guardadas/huella.ts (la prueba unitaria las compara). */
export const HUELLA_VIEJA: string = sha256Hex(jsonCanonico({ formato: FORMATO_VIEJO, entradas, precio, versiones }));

export interface SimulacionViejaFicticia {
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
export function simulacionViejaFicticia(usuarioId: string): SimulacionViejaFicticia {
  return {
    usuarioId,
    instrumentoId: entradas.instrumentoId,
    nemotecnico: entradas.nemotecnico,
    lado: entradas.lado,
    cantidad: 100n,
    precioLimite: entradas.precioLimite,
    comisionista: entradas.comisionista,
    saldo: null,
    fuentePrecio: precio.fuente,
    precioUsado: precio.precio,
    semilla: versiones.reproduccion.semilla,
    trayectorias: versiones.reproduccion.trayectorias,
    huella: HUELLA_VIEJA,
    formato: FORMATO_VIEJO,
    entradas,
    precio,
    versiones,
    resultado,
  };
}
