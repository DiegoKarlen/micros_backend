<!-- Para cambios en proyecto-actualizado/codigo (MICROS 2.0). Reglas en proyecto-actualizado/codigo/AGENTS.md -->

## Qué hace

<!-- Una o dos líneas. -->

## Requerimientos que implementa

<!--
Códigos de los docs 3, 5 y 6, por ejemplo: V-02, V-06, RN-08. El CI (job traceability) exige al menos uno.
Solo si el título empieza con chore, ci, docs, build o refactor y no implementa ninguno,
dejá la línea "Requerimientos: ninguno" y explicá abajo por qué. Si citás códigos, borrala.
-->

Requerimientos: ninguno

-

## Tests agregados

<!-- Un renglón por test, con el código del requerimiento en el nombre. -->

-

## Cómo probarlo

<!-- Pasos para verlo funcionar. -->

## Definition of Done

- [ ] Hace lo que piden los criterios de aceptación citados, ni más ni menos.
- [ ] Cada criterio tiene su test con el código en el nombre, y los tests pasan.
- [ ] Pasan `pnpm lint`, `pnpm typecheck` y `pnpm test`.
- [ ] Respeta las capas (route → controller → service → repository) y el filtro por empresa activa.
- [ ] No hay tests salteados ni desactivados.
- [ ] No tiene secretos; las variables nuevas están en `.env.example`.
- [ ] Nombres técnicos en inglés y textos para el usuario en español.
- [ ] Si cambió algo que describe un documento o un `AGENTS.md`, se actualizó en este PR.
