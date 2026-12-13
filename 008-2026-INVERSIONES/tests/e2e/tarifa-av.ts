// Ayuda de los e2e de /operar (decisión y minimalista): una tarifa ficticia de Acciones & Valores para los dos lados, vigente desde hoy. Solo
// inserción (las tarifas no se pueden deshacer): por eso es la de A&V y no la de Trii, que el e2e de tarifas carga después. Idempotente: si ya hay una
// de A&V no hace nada. Datos inventados. No es una prueba.
import { baseE2E } from "./cuentas";
import { hoyDelE2E } from "./base";

export async function sembrarTarifaAV(): Promise<void> {
  const db = baseE2E();
  if ((await db.tarifaComision.count({ where: { comisionista: "AV" } })) > 0) return;
  const autor = await db.usuario.findFirstOrThrow({ where: { rol: "DUENO" }, select: { id: true } });
  for (const lado of ["COMPRA", "VENTA"] as const) {
    const ultima = (await db.tarifaComision.findFirst({ orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
    await db.tarifaComision.create({
      data: {
        version: ultima + 1, comisionista: "AV", lado, porcentaje: "0.3137", minimoPorOrden: "9.17", fijoPorOrden: "0", ivaPct: "0", otrosCargos: [],
        vigenteDesde: hoyDelE2E(), motivo: "Tarifa ficticia del e2e de la decisión", autorId: autor.id,
      },
    });
  }
}
