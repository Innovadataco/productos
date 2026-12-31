/** Arma lo que la pantalla muestra a partir de los conteos. */
import type { HorasDelDia, MensajeAgente, TramoHora } from "./contrato-provisional";
import { fraseDe } from "./frase";
import { huella } from "./huella";
import { nivelDe, nivelDeTramo, type Regla } from "./nivel";
import { preguntasDe } from "./preguntas";
import type { Resumen } from "./resumen";
import { horaDeReloj, relojDe } from "./tiempo";

export function mensajeDe(r: Resumen, regla: Regla): MensajeAgente {
  const nivel = nivelDe(r, regla);
  const contenido = { nivel, texto: fraseDe(r, nivel, regla.lectura), opciones: preguntasDe(r) };
  // Sin la hora del cálculo: si nada cambió, es el mismo mensaje.
  return { id: `m-${huella(contenido, 12)}`, ...contenido };
}

export function horasDe(r: Resumen, regla: Regla): HorasDelDia {
  const relojes = r.tramos.map((t) => relojDe(t.desde, r.zona));
  const tramos = r.tramos.map((t, i): TramoHora => {
    const { hora } = relojes[i]!;
    // El día que se atrasa el reloj, una hora aparece dos veces.
    const vez = relojes.slice(0, i + 1).filter((x) => x.hora === hora).length;
    const corre = i === r.tramos.length - 1;
    return {
      id: vez === 1 ? `h-${hora}` : `h-${hora}-${vez}`,
      etiqueta: horaDeReloj(corre ? relojDe(r.ahora, r.zona) : relojes[i]!),
      menciones: t.menciones,
      enContra: t.enContra,
      sinAnalizar: t.menciones - t.analizadas,
      nivel: nivelDeTramo(r, t, regla),
    };
  });
  return tramos as unknown as HorasDelDia;
}
