/** Arma lo que la pantalla muestra a partir de los conteos. */
import type { HorasDelDia, MensajeAgente, TramoHora } from "@/pantallas/contrato/ahora";
import { fraseDe } from "./frase";
import { huella } from "./huella";
import { nivelDe, nivelDeTramo, type Regla } from "./nivel";
import { preguntasDe } from "./preguntas";
import type { Resumen, TramoResumen } from "./resumen";
import { horaDeReloj, relojDe } from "./tiempo";

export function mensajeDe(r: Resumen, regla: Regla): MensajeAgente {
  const nivel = nivelDe(r, regla);
  const contenido = { nivel, texto: fraseDe(r, nivel, regla.lectura), opciones: preguntasDe(r) };
  // Sin la hora del cálculo: si nada cambió, es el mismo mensaje.
  return { id: `m-${huella(contenido, 12)}`, ...contenido };
}

export function horasDe(r: Resumen, regla: Regla): HorasDelDia {
  const relojes = r.tramos.map((t) => relojDe(t.desde, r.zona));
  const aHora = (t: TramoResumen, i: number): TramoHora => {
    const { hora } = relojes[i]!;
    // El día que se atrasa el reloj, una hora aparece dos veces.
    const vez = relojes.slice(0, i + 1).filter((x) => x.hora === hora).length;
    const corre = i === r.tramos.length - 1;
    return {
      id: vez === 1 ? `h-${hora}` : `h-${hora}-${vez}`,
      etiqueta: horaDeReloj(corre ? relojDe(r.ahora, r.zona) : relojes[i]!),
      menciones: t.menciones,
      enContra: t.enContra,
      sinAnalizar: t.sinAnalizar,
      nivel: nivelDeTramo(r, t, regla),
    };
  };
  const [primero, ...resto] = r.tramos;
  return [aHora(primero, 0), ...resto.map((t, i) => aHora(t, i + 1))];
}
