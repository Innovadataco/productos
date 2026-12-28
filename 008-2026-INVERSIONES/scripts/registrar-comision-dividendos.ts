/**
 * Registra el neto real que Trii paga de cada dividendo ya cargado, del CSV del dueño (INV-SPEC-28: la comisión de
 * dividendo de Trii). Sin él, la caja de la conciliación cuenta el dividendo del archivo de Trii, que está por encima de lo
 * que Trii paga.
 *   npx tsx scripts/registrar-comision-dividendos.ts --archivo <neto-real.csv> --email <correo-del-dueño> [--aplicar]
 *   npx tsx scripts/registrar-comision-dividendos.ts --deshacer --carga <id> --email <correo-del-dueño> [--aplicar]
 * - Contrato del CSV en src/dividendos/comision/csv.ts: fecha,nemotecnico,neto,fuente (APP_TRII). Todo o nada.
 * - La diferencia con el valor del archivo entra a la caja como ajuste COMISION_DIVIDENDO_TRII (fecha de pago, fuente
 *   EXTRACTO); se suma lo ya ajustado (el estimado del importador incluido): repetir el CSV no escribe nada. Sin
 *   dividendo para esa fecha y especie, la fila se omite: este comando nunca crea un dividendo. Un real ya cargado que
 *   difiere (REAL_DIVERGENTE) rechaza el archivo: primero --deshacer, que compensa sin borrar.
 * - Sin --aplicar es ensayo: valida contra la base y cuenta, sin escribir. Con --aplicar escribe por el camino único
 *   (src/dividendos/comision/guardar.ts y deshacer.ts).
 * - En producción va por la vía B: `cargar-prod.sh registrar-comision-dividendos` (CSV en el sobre) o
 *   `cargar-prod.sh deshacer-comision-dividendos` (sin archivo), con --email (y --carga) y --aplicar en la cabecera
 *   (docs/despliegue/produccion.md §11); inv-cargar los pasa por su lista blanca.
 * - Lee un archivo REGULAR con tope (src/lib/archivo-acotado.ts). Usa DATABASE_URL y las claves de cifrado del entorno
 *   (el crudo de cada fila se guarda cifrado). Imprime solo el modo, conteos, códigos, números de línea e ids internos:
 *   nunca valores, fechas, especies ni el correo (src/dividendos/comision/salida.ts). El nombre del archivo no se guarda:
 *   la carga dice «comision-dividendos.csv» y la identifica su sha256.
 * Salida: 0 bien · 1 error de la base o del cifrado · 2 uso o archivo ilegible · 3 rechazado (no escribió nada).
 */
import { PrismaClient } from "@prisma/client";
import { emitir, salidaError, type SalidaCli } from "../src/datos-oficiales/registro/reporte";
import { leerArgumentosComision, salidaUsoComision, type ArgumentosComision } from "../src/dividendos/comision/argumentos";
import { MAX_BYTES_COMISION } from "../src/dividendos/comision/csv";
import { deshacerComision } from "../src/dividendos/comision/deshacer";
import { registrarComision } from "../src/dividendos/comision/registrar";
import { salidaArchivoComision, salidaDeshacer, salidaRegistrar } from "../src/dividendos/comision/salida";
import { leerArchivoAcotado } from "../src/lib/archivo-acotado";

// La imagen del migrador trae NODE_ENV=production: allí el CLI corre por la vía B (§11 del runbook).
const opciones = { produccion: process.env.NODE_ENV === "production" };

async function conBase(trabajo: (db: PrismaClient) => Promise<SalidaCli>): Promise<SalidaCli> {
  const db = new PrismaClient();
  try {
    return await trabajo(db);
  } finally {
    await db.$disconnect();
  }
}

async function ejecutar(a: Extract<ArgumentosComision, { ok: true }>): Promise<SalidaCli> {
  if (a.operacion === "DESHACER") return conBase(async (db) => salidaDeshacer(await deshacerComision(db, { cargaId: a.cargaId, email: a.email, aplicar: a.aplicar }), opciones));
  const leido = leerArchivoAcotado(a.archivo, MAX_BYTES_COMISION);
  if (!leido.ok) return salidaArchivoComision(leido.codigo, opciones);
  return conBase(async (db) => salidaRegistrar(await registrarComision(db, { contenido: leido.bytes, email: a.email, aplicar: a.aplicar }), opciones));
}

async function main(): Promise<SalidaCli> {
  const a = leerArgumentosComision(process.argv.slice(2));
  return a.ok ? ejecutar(a) : salidaUsoComision(a.codigo, opciones);
}

// exitCode y no exit(): en macOS stdout por tubería es asíncrono y exit() podría cortar la salida. El catch va después
// del then: también atrapa un fallo al cerrar la base o al escribir la salida.
main()
  .then((s) => {
    process.exitCode = emitir(s, console);
  })
  .catch((e: unknown) => {
    process.exitCode = emitir(salidaError(e, opciones), console);
  });
