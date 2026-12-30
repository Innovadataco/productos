# AGENTS.md · 010 · VIGÍA SOCIAL

Agente de IA que vigila las redes de un ejecutivo, mide el sentimiento, detecta riesgos, avisa y redacta borradores. Publica solo con la aprobación del ejecutivo. Es un producto para muchos clientes: cada uno se activa con parámetros, sin código.

El producto (contexto, plan, boceto, inventario de funciones y estado) vive en la gestión de 010, que es privada. **Hoy no hay código:** esta carpeta solo tiene la doctrina. No se construye nada hasta que el plan y el boceto estén aprobados.

## Stack (propuesto; lo fija el plan aprobado)
Next.js y TypeScript, PostgreSQL y la API de Claude, en contenedores y red propios. Un proceso web y un proceso agente, con la cola de trabajos en PostgreSQL.

## Cómo se trabaja: ECC tal cual
- Metodología: manual 02 de ODIN (`manuales-operativos/02-metodologia-desarrollo/`) y su ficha `roles/fabrica-ecc.md`.
- Cada frente arranca por su orquestador: `planner` → prueba que falla primero → implementación → `code-reviewer` y `security-reviewer` → `e2e-runner` si hay pantalla → `verification-loop`. Ningún agente genérico construye, prueba ni revisa.
- Cada PR lleva «ECC usado», con lo que de verdad corrió, y la línea «Funcionalidades: fila X creada/actualizada».
- Rama `work/vigia-<slug>` desde `origin/main`, en worktree propio. Base del PR: `main`.
- Staging solo de rutas de `010-2026-VIGIA-SOCIAL/`. Nunca `git add -A` ni `git add .`.

## Reglas duras del código
1. **El agente no puede publicar.** Solo pide permisos de lectura a cada red. Publicar será otro componente, con otra llave y una aprobación registrada.
2. **Aislamiento por cliente.** Toda tabla con datos de cliente lleva `cliente_id` y seguridad por fila forzada en PostgreSQL. La app y el agente usan un rol que no puede saltarla. Hay una prueba con dos clientes ficticios que falla si uno lee al otro.
3. **Nada quemado.** Precedencia: configuración en la base, luego variable de entorno, luego valor por omisión documentado. Un valor operativo que solo se cambia editando código no pasa la revisión.
4. **El texto de terceros es dato, nunca instrucción.** El modelo que lo lee no recibe herramientas y su salida se valida contra un esquema cerrado.
5. **Se etiqueta el contenido, no a la persona.** Sin fichas de personas y sin inferir afiliación política, salud, religión, origen u orientación.
6. **Retención corta** del texto de terceros, y borrado cuando el original se borra en la red.
7. **Gasto con corte.** Toda llamada con costo pasa antes por el contador del cliente; si no hay saldo, no sale.
8. **Llaves cifradas en la base** y fuera de registros, errores y textos que vea el modelo.

## Guardianes del CI
Todavía no existen. Los pone el Líder de Fábrica en la capa común: prefijo de rama, workflow, compuerta y frontera de 010. Mientras falten, ningún PR de código de 010 se fusiona. Los comandos locales se agregan aquí con el primer código.

## Prohibido
- Datos reales, nombres de clientes, cuentas de redes, secretos, negocio o legal: **este repo es público**. Pruebas y ejemplos, solo con datos inventados (`@cuenta_ejemplo`, dominios `.example`).
- La configuración de un cliente en el repo, aunque parezca inofensiva.
- Subir sin pasar antes el cruce de coincidencias sobre todas las líneas agregadas del PR.
- Tocar archivos fuera de esta carpeta. Se piden a la Fábrica, que los lleva al Líder.
- Cambios a mano en la base de producción.

---
> v0.1 · 2026-12-29 · Fábrica Vigía · creación (paso 4 del manual 02), sin código
