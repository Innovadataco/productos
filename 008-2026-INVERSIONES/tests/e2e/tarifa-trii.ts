// Ayuda de los e2e de /operar desde D6 (E2', D-039 fase 2): el comisionista del dueño es fijo, TRII, sin selector. Esta es la tarifa ficticia de Trii para los dos lados, vigente
// desde hoy, con LAS MISMAS cifras ficticias de tarifa-av.ts (0,3137 %, mínimo 9,17): así los montos de los e2e del dueño no cambian. Solo inserción (las tarifas no se pueden deshacer).
// Idempotente: si ya hay una de Trii no hace nada. La familia sigue con la de A&V (tarifa-av.ts). Datos inventados. No es una prueba.
import { baseE2E } from "./cuentas";
import { hoyDelE2E } from "./base";

export async function sembrarTarifaTrii(): Promise<void> {
  const db = baseE2E();
  if ((await db.tarifaComision.count({ where: { comisionista: "TRII" } })) > 0) return;
  const autor = await db.usuario.findFirstOrThrow({ where: { rol: "DUENO" }, select: { id: true } });
  for (const lado of ["COMPRA", "VENTA"] as const) {
    const ultima = (await db.tarifaComision.findFirst({ orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
    await db.tarifaComision.create({
      data: {
        version: ultima + 1, comisionista: "TRII", lado, porcentaje: "0.3137", minimoPorOrden: "9.17", fijoPorOrden: "0", ivaPct: "0", otrosCargos: [],
        vigenteDesde: hoyDelE2E(), motivo: "Tarifa ficticia de Trii del e2e del dueño", autorId: autor.id,
      },
    });
  }
}
