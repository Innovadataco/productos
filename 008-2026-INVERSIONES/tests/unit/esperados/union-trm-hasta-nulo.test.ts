// INV-SPEC-18 · F4 · VERDE (ALTO-1) · una vigencia OFICIAL de la TRM con `hasta` nulo (abierta) cubre todo día desde su `desde`: ni lanza ni descarta un esperado legítimo.
// Los bordes que SIGUEN cerrando: el valor distinto, el `desde` que no es el del esperado y un pago anterior al `desde`. Solo datos ficticios.
import { describe, expect, it } from "vitest";
import { D, dia, trmDelDia } from "./apoyo";
import { trmAbierta } from "./apoyo-trm-abierta";
import { OFICIAL_DEL_PAGO, SIN_RETENCION_ESTIMADA, TRM_DEL_PAGO, cargarUnion, decretoUsd, entradaDe, esperadoConMontos, trmDelPago, unirEntrada, type TrmOficial } from "./apoyo-union";

const abierta = (desde: string, valor: string): TrmOficial => trmAbierta(desde, D(valor));
const unir = async (e: ReturnType<typeof entradaDe>) => unirEntrada(await cargarUnion(), e);

describe("vigencia oficial con hasta nulo (abierta)", () => {
  it("cubre el día de pago: un USD con la TRM del día y provisional=false se une, sin lanzar", async () => {
    const d = decretoUsd();
    const r = await unir(entradaDe(d, esperadoConMontos(d, trmDelPago(), SIN_RETENCION_ESTIMADA), abierta("2028-03-17", TRM_DEL_PAGO)));
    expect([r.unidos.length, r.descartados]).toEqual([1, []]);
  });

  it("cubre un pago POSTERIOR a su desde (la TRM del fin de semana, pagada el domingo) y un pago muy posterior", async () => {
    for (const pago of ["2028-03-19", "2028-04-28"]) {
      const d = decretoUsd({ fechaPago: dia(pago) });
      const e = esperadoConMontos(d, trmDelDia(TRM_DEL_PAGO, dia("2028-03-17")), SIN_RETENCION_ESTIMADA);
      expect((await unir(entradaDe(d, e, abierta("2028-03-17", TRM_DEL_PAGO)))).unidos, pago).toHaveLength(1);
    }
  });

  it("el provisional=true NO se une con una vigencia abierta: cubre todo día desde su desde, así que nunca es provisional (BAJO-1)", async () => {
    const d = decretoUsd();
    const e = esperadoConMontos(d, { valor: D("3999.5"), desde: dia("2028-03-15"), esDelDia: false }, SIN_RETENCION_ESTIMADA);
    const r = await unir(entradaDe(d, e, abierta("2028-03-15", "3999.5")));
    expect([r.unidos.length, r.descartados]).toEqual([0, ["TRM_INCOHERENTE"]]);
  });

  it("sigue cruzando el valor: la vigencia abierta con otro valor descarta con TRM_INCOHERENTE", async () => {
    const d = decretoUsd();
    const r = await unir(entradaDe(d, esperadoConMontos(d, trmDelPago(), SIN_RETENCION_ESTIMADA), abierta("2028-03-17", "4000.123458")));
    expect([r.unidos.length, r.descartados]).toEqual([0, ["TRM_INCOHERENTE"]]);
  });

  it("sigue cruzando el desde: la vigencia abierta de OTRO día no es la del esperado", async () => {
    const d = decretoUsd();
    const r = await unir(entradaDe(d, esperadoConMontos(d, trmDelPago(), SIN_RETENCION_ESTIMADA), abierta("2028-03-16", TRM_DEL_PAGO)));
    expect(r.descartados).toEqual(["TRM_INCOHERENTE"]);
  });

  it("un pago ANTERIOR al desde con provisional=false no lo cubre ni una vigencia abierta", async () => {
    const d = decretoUsd({ fechaPago: dia("2028-03-16") });
    const e = esperadoConMontos(d, trmDelDia(TRM_DEL_PAGO, dia("2028-03-17")), SIN_RETENCION_ESTIMADA);
    expect((await unir(entradaDe(d, e, abierta("2028-03-17", TRM_DEL_PAGO)))).descartados).toEqual(["TRM_INCOHERENTE"]);
  });

  it("control: la vigencia cerrada del mismo día (OFICIAL_DEL_PAGO) también une, así la abierta no es un caso aparte", async () => {
    const d = decretoUsd();
    expect((await unir(entradaDe(d, esperadoConMontos(d, trmDelPago(), SIN_RETENCION_ESTIMADA), OFICIAL_DEL_PAGO))).unidos).toHaveLength(1);
  });
});
