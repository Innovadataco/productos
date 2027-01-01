/**
 * Vitrina de la pantalla «Ahora»: /vitrina?estado=<escenario>. Con `campo=1` sale también el campo para escribir; con `larga=1`, las respuestas son largas. Solo existe con VIGIA_VITRINA=1 (next.config.ts).
 * Todo lo que muestra es inventado.
 */
import { GeistSans } from "geist/font/sans";
import { elegirEscenario } from "./escenario";
import { VitrinaAhora } from "./VitrinaAhora";

interface PropsPagina {
  readonly searchParams: Promise<{ readonly estado?: string | string[]; readonly campo?: string | string[]; readonly larga?: string | string[] }>;
}

export default async function Vitrina({ searchParams }: PropsPagina) {
  const { estado, campo, larga } = await searchParams;
  const nombre = elegirEscenario(estado);
  return (
    <div className={GeistSans.variable}>
      <VitrinaAhora key={nombre} inicial={nombre} campoLibre={campo === "1"} larga={larga === "1"} />
    </div>
  );
}
