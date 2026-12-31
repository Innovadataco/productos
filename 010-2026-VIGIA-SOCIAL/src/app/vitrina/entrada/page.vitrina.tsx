/**
 * Vitrina de las pantallas de entrada: /vitrina/entrada?estado=<nombre>&equipo=computador&resultado=falla. Solo
 * existe con VIGIA_VITRINA=1 (next.config.ts). Todo lo que muestra es inventado.
 */
import { GeistSans } from "geist/font/sans";
import { elegirEscenario, type Parametros } from "./escenarios.ficticio";
import { VitrinaEntrada } from "./VitrinaEntrada";

export default async function VitrinaDeEntrada({ searchParams }: { readonly searchParams: Promise<Parametros> }) {
  const escenario = elegirEscenario(await searchParams);
  return (
    <div className={GeistSans.variable}>
      <VitrinaEntrada key={JSON.stringify(escenario)} {...escenario} />
    </div>
  );
}
