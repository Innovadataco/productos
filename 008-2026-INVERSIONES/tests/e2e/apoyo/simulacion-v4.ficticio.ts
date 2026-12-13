/**
 * D-039 fase 2 (E2') · una simulación guardada v4 (veredicto-v4, la fila del DUEÑO de E1: sin caja, sin portafolio, sin señales) con datos INVENTADOS, lista para insertar con Prisma en la base e2e
 * para un `usuarioId`. Es la contrapartida de simulacion-v3.ficticio.ts y de simulacion-vieja.ficticio.ts (v2): la v5 de E2' trae `versiones.senales` y `resultado.senales`; esta no, y se sigue leyendo.
 * GENERADA con el código de src ANTES de subir VERSION_VEREDICTO a «veredicto-v5»: sale de copiar* + versionesDeDueno + armarFilaDueno, y su huella es la que calculó `armarFilaDueno` (no la recalculo a mano).
 * Para repetirla: ~/INV-008-FABRICA/d039/fase2/scripts/generar-simulacion-v4.ts (comando en su cabecera), sobre el commit e1538348d. El formato sigue siendo `simulacion-guardada-v1`.
 * Uso (en un e2e): `await baseE2E().simulacionGuardada.create({ data: simulacionV4Ficticia(usuarioId) })`.
 */
export const FORMATO_V4 = "simulacion-guardada-v1";
export const VERSION_VEREDICTO_V4 = "veredicto-v4";
/** La huella de la fila v4, tal como la calculó `armarFilaDueno` al generarla. */
export const HUELLA_V4: string = "25863a87ae2e52784c4f94dc431cb45fa24c843e2b83f7566df5bdb213430e25";

const entradas = {
  "cantidad": "50",
  "comisionista": "TRII",
  "instrumentoId": "ficticia-v4-a",
  "lado": "COMPRAR",
  "nemotecnico": "FICTICIA-V4A",
  "precioActual": "2199.000000",
  "precioLimite": "2200.250000",
  "punta": null,
  "recibidas": {
    "cantidad": "50",
    "comisionista": "TRII",
    "instrumentoId": "ficticia-v4-a",
    "lado": "COMPRAR",
    "precioActual": "2.199",
    "precioLimite": "2.200,25",
    "saldoComisionista": ""
  },
  "saldo": null
} as const;

const precio = {
  "avisoYahoo": "YAHOO_NO_ENCONTRADO",
  "fechaCierre": null,
  "fuente": "ESCRITO_TRII",
  "instanteBarra": null,
  "origenYahoo": null,
  "precio": "2199.000000",
  "traidoEn": null
} as const;

const versiones = {
  "cierre": {
    "fecha": "2027-04-05",
    "fuente": "YAHOO",
    "traidoEn": "2027-04-05T23:00:00.000Z"
  },
  "fuenteCaja": "NO_APLICA",
  "hoy": "2027-04-06",
  "instanteCalculo": "2027-04-06T15:26:40.000Z",
  "motor": "local",
  "plan": null,
  "puntos": "puntos-v1",
  "reproduccion": {
    "semilla": 52211,
    "trayectorias": 2000
  },
  "tarifaCompra": {
    "comisionista": "TRII",
    "version": 3,
    "vigenteDesde": "2027-01-01"
  },
  "tarifaVenta": {
    "comisionista": "TRII",
    "version": 4,
    "vigenteDesde": "2027-01-01"
  },
  "veredicto": "veredicto-v4"
} as const;

const resultado = {
  "decisionEnviada": true,
  "decisionNoEnviada": null,
  "degradadas": [],
  "practica": null,
  "tecnica": {
    "comision": {
      "fuente": "HISTORIA",
      "texto": "estimada con su historia; la tarifa real puede ser distinta · con sus órdenes de compra",
      "valor": "$ 330"
    },
    "condiciones": "FICTICIA-V4A · compra de 50 a $ 2.200,25 · precio usado: escrito (trii) $ 2.199",
    "decision": {
      "cifras": [
        {
          "clave": "paga",
          "grande": true,
          "texto": "Paga $ 110.343"
        }
      ],
      "secciones": [
        {
          "clave": "equilibrio",
          "filas": [
            {
              "rotulo": "Equilibrio",
              "texto": "$ 2.207 por acción"
            }
          ],
          "titulo": "Equilibrio"
        }
      ],
      "tick": null
    },
    "especies": [
      {
        "cantidadAntes": "100",
        "cantidadDespues": "150",
        "nemotecnico": "FICTICIA-V4A"
      }
    ],
    "notas": [
      "Es el precio de la especie operada: el que escribió en trii Pro."
    ],
    "valorOrden": "$ 110.013"
  }
} as const;

export interface SimulacionV4Ficticia {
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
export function simulacionV4Ficticia(usuarioId: string): SimulacionV4Ficticia {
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
    huella: HUELLA_V4,
    formato: FORMATO_V4,
    entradas,
    precio,
    versiones,
    resultado,
  };
}
