# MICROS 2.0 · Guía para personas y asistentes de IA

Leé este archivo antes de escribir código en `codigo/`. Vale igual para una persona que para un asistente de IA (Claude, Copilot, Cursor u otro). Si una regla de acá choca con lo que te piden, frená y preguntá antes de seguir.

## Qué es

MICROS es una app para seguir en vivo los micros escolares. Tiene tres partes:

- La **empresa** arma recorridos, vehículos, conductores y pasajeros.
- El **conductor** hace el viaje desde el celular: marca quién sube y quién baja, y manda su ubicación.
- La **familia** ve dónde está el micro, recibe avisos y avisa cuando el chico no viaja.

La 2.0 se hace desde cero, alineada con los requerimientos nuevos. La versión 1 (la raíz de este repositorio) sirve solo como referencia: no se copia código tal cual.

## Fuente de verdad

Los documentos de `../documentacion/` mandan. Si el código y un documento no coinciden, el documento gana. Si el documento está mal o le falta algo, se corrige el documento en su propio PR antes de programar.

| Doc                            | Qué tiene                                         | Cuándo leerlo                         |
| ------------------------------ | ------------------------------------------------- | ------------------------------------- |
| 1 · Visión y alcance           | Qué es el producto y qué entra en la versión 1    | Para entender el contexto             |
| 2 · Glosario                   | Qué significa cada palabra                        | Antes de ponerle nombre a algo        |
| 3 · Listado de funcionalidades | Cada funcionalidad con su código (F-, V-, E-…)    | Para ubicar lo que vas a hacer        |
| 4 · Flujos y pantallas         | Cómo usa la app cada persona                      | Antes de hacer una pantalla           |
| **5 · Reglas de negocio**      | Reglas (RN-xx), decisiones (D-xx) y parámetros    | **Siempre**, antes de tocar lógica    |
| **6 · Requerimientos**         | Criterios de aceptación y no funcionales (RNF-xx) | **Siempre**: cada criterio es un test |
| **7 · Modelo de datos**        | Tablas, campos y relaciones                       | Antes de tocar la base                |
| **8 · Diseño de la API**       | Módulos, endpoints y reglas de organización       | Antes de tocar el backend             |

**Doc 8 en `.md` y en Word:** cada PR cambia solo `8 · Diseño de la API.md`, que es el que manda. El Word se regenera desde el `.md` en un PR aparte, con `node scripts/word-from-markdown.mjs` (usa pandoc en Docker y el Word actual como plantilla de estilos). Hasta entonces el Word puede quedar atrasado.

Decisión D-43: todo lo técnico va en inglés. Los documentos 7 y 8 ya usan los nombres en inglés, y el glosario español → inglés está en el documento 7, sección «Nombres técnicos (D-43)». Para un nombre nuevo, se usa ese glosario.

## Estructura

```
codigo/
├── backend/    API (Express 5 + TypeScript + Zod)
├── frontend/   Panel web (React 19 + Vite)
├── app/        App del celular (Expo + React Native)
├── shared/     Esquemas Zod y tipos que usan los tres (@micros/shared)
└── database/   MySQL 8 local con Docker
```

Cada carpeta tiene su propio `AGENTS.md` con sus reglas. Leelo también.

**Trabajo en paralelo:** quién es dueño de cada carpeta, qué archivos son compartidos, cómo pedir un cambio de la API y qué tarea tiene cada uno están en [TRABAJO-EN-PARALELO.md](TRABAJO-EN-PARALELO.md).

## Comandos

Desde `codigo/`, con la versión de Node de `.nvmrc` y pnpm (`corepack enable`):

```bash
pnpm install         # instala todo el monorepo
pnpm lint            # ESLint en todos los paquetes
pnpm typecheck       # TypeScript en todos los paquetes
pnpm test            # tests de todos los paquetes y de scripts/
pnpm test:coverage   # tests unitarios con cobertura (shared pide 90 % de líneas y ramas)
pnpm format          # Prettier
pnpm traceability    # genera traceability.md: qué tests cubren cada código de requerimiento
pnpm --filter @micros/backend dev    # levanta la API
pnpm --filter @micros/frontend dev   # levanta la web
pnpm --filter @micros/app start      # levanta Metro para la app
```

Antes de dar algo por terminado tienen que pasar `pnpm lint`, `pnpm format:check`, `pnpm typecheck` y `pnpm test:coverage`, y en el backend `pnpm --filter @micros/backend test:coverage:all` (con la base de `database/` levantada).

## CI

Cada PR corre `.github/workflows/ci-v2.yml`. El check que tiene que estar en verde para mergear es **`ci-v2`**, que junta a todos los demás:

| Job                 | Qué revisa                                                                                                     | Cómo correrlo local (desde `codigo/`)                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `lint`              | ESLint y formato de Prettier                                                                                   | `pnpm lint` y `pnpm format:check`                                                                                             |
| `typecheck`         | TypeScript en todos los paquetes                                                                               | `pnpm typecheck`                                                                                                              |
| `unit tests`        | Tests unitarios con cobertura; shared necesita 90 % de líneas y ramas                                          | `pnpm test:coverage` y `node --test "scripts/*.test.mjs"`                                                                     |
| `integration tests` | Tests contra MySQL 8; cobertura del backend (unitarios + integración) de 90 % de líneas y ramas, y que no baje | `pnpm --filter @micros/backend test:coverage:all` y `node scripts/coverage-ratchet.mjs`, con la base de `database/` levantada |
| `mutation tests`    | Mutation score de 80 % en los services, lib y shared que cambia el PR                                          | `node scripts/mutation-changed.mjs origin/main`                                                                               |
| `audit`             | Dependencias con vulnerabilidades altas o críticas                                                             | `pnpm audit --audit-level high`                                                                                               |
| `secrets`           | gitleaks busca claves o contraseñas en los commits                                                             | `gitleaks git` (si lo tenés instalado)                                                                                        |
| `traceability`      | Que el PR cite requerimientos, y el reporte de qué tests cubren cada uno                                       | `pnpm traceability`                                                                                                           |

Si el PR no toca `proyecto-actualizado/codigo/`, los jobs de código se saltean y `ci-v2` pasa igual. `secrets` y `traceability` corren siempre.

**Dónde corre:** en los runners de GitHub (`ubuntu-latest`), gratis porque el repo es público. Nunca en un runner propio: un PR de un fork ejecutaría su código en esa máquina. Un push nuevo al mismo PR cancela la corrida anterior. El CI de la versión 1 (`ci.yml`) corre solo si cambia el código de la raíz. Además, cada lunes corren el mutation testing completo (`mutation-weekly.yml`) y gitleaks sobre todo el historial (`secrets-weekly.yml`).

**Regla de trazabilidad:** el título o el cuerpo del PR tiene que citar al menos un código de requerimiento (`V-02`, `RN-08`, `RNF-19`…). La única excepción: si el título empieza con `chore`, `ci`, `docs`, `build` o `refactor` y no implementa ningún requerimiento, el cuerpo lleva la línea `Requerimientos: ninguno`. Los comentarios de la plantilla no cuentan.

## Qué es un test válido

Un test sirve si falla cuando el código hace algo mal. La cobertura dice qué código corrió; no dice si algún test lo revisó. Por eso además se mide el **mutation score**: Stryker cambia el código a propósito (un `<` por `<=`, un mensaje por `""`, saca un `if`) y cuenta cuántos de esos cambios hace fallar algún test.

Un test válido:

1. **Verifica comportamiento observable:** la respuesta HTTP (estado, código de error, mensaje, cuerpo) o lo que queda guardado, nunca cómo está escrito el código por dentro (qué método se llamó, con qué forma de consulta).
2. **Tiene asserts concretos** sobre el resultado y sobre los efectos: las filas que quedan en la base, la fila del registro de cambios (`before`, `after`, `action`), el mail o el texto que se manda. Se compara el valor exacto (`toEqual`, `toBe`); `toBeDefined`, `toBeTruthy` o `expect(x).not.toThrow()` solos no prueban nada.
3. **No mockea lo que prueba.** Se usan los services reales sobre los repositories en memoria (`testServices()`, `companyWorld()`); los dobles van solo en los bordes (base, mail, hora, red).
4. **Los tests de integración usan MySQL real** (`tests/integration/`). Un repository se prueba con lo que devuelve la base, no con un Prisma falso.
5. **Prueba los bordes:** el valor justo en el límite (vence a la hora exacta, el último administrador, la página que queda vacía) y los dos lados de cada regla.
6. **Lleva en el nombre el código del criterio de aceptación o de la regla** (`[V-02]`, `[RN-08]`).

Pisos que revisa el CI:

- **Cobertura:** 90 % de líneas y ramas en backend (unitarios + integración, `pnpm --filter @micros/backend test:coverage:all`) y en shared. Además no puede bajar respecto de `coverage-baseline.json` ni del piso de `main` (`scripts/coverage-ratchet.mjs`). Si subió, se guarda el piso nuevo con `node scripts/coverage-ratchet.mjs --update`.
- **Mutation score:** 80 % en los archivos de `backend/src/services`, `backend/src/lib` y `shared/src` que cambia el PR (`node scripts/mutation-changed.mjs origin/main`). La corrida completa es semanal (`.github/workflows/mutation-weekly.yml`); local, `pnpm --filter @micros/backend test:mutation` deja el reporte en `reports/mutation/index.html`.

Un mutante que sobrevive se mata con un test mejor, o sacando el código que no puede pasar (una rama defensiva que nunca corre). Nunca se ignora un mutante ni se marca código para que Stryker no lo mire.

## Reglas obligatorias

1. **Capas fijas en el backend:** route → controller → service → repository.
   - El **controller** valida la entrada con Zod, llama a un service y arma la respuesta. No tiene reglas de negocio ni toca la base.
   - El **service** tiene las reglas de negocio y los permisos.
   - El **repository** es el único que usa Prisma.
2. **Multiempresa:** toda consulta filtra por la empresa activa que viene en el token, nunca por un id que mande el cliente. Un dato de otra empresa responde **404**, no 403 (RN-08).
3. **Nombres técnicos en inglés** (D-43): carpetas, archivos, variables, funciones, rutas, tablas y campos. Lo que ve el usuario (pantallas, mensajes, errores para mostrar) va en español.
4. **Cada criterio de aceptación tiene su test**, con el código del requerimiento o de la regla en el nombre del test. Ejemplo: `it('[V-02] notifies the family when the child gets on', ...)`.
5. **Nunca desactivar, saltear ni borrar un test para que pase el CI** (`.skip`, `.only`, `xit`, comentarlo o bajar un umbral). Si un test falla, se arregla el código o, si el test está mal, se corrige el test y se explica en el PR.
6. **Nunca secretos en el código:** claves, contraseñas y tokens van en `.env` (que no se sube). Cada variable nueva se suma a `.env.example` con un valor de ejemplo y se valida con Zod al arrancar.
7. **Esquemas compartidos:** lo que viaja entre backend, web y app (cuerpos de request y response) se define una sola vez en `shared/` con Zod. No se escriben tipos de la API a mano en la web ni en la app.
8. **PRs chicos:** un PR hace una sola cosa y cita los requerimientos que implementa (por ejemplo `Implementa V-02, V-06`).
9. **Conventional Commits:** `feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`. Ejemplo: `feat(backend): start a trip (V-01)`.
10. **Nada fuera de los documentos:** si algo no está en los docs 3, 5 o 6, no se programa. Se propone primero como cambio de documento.

## Definition of Done

Un cambio está terminado cuando:

- [ ] Hace lo que piden los criterios de aceptación citados, ni más ni menos.
- [ ] Cada criterio tiene su test con el código en el nombre, los tests pasan y son válidos (ver «Qué es un test válido»).
- [ ] Pasan `pnpm lint`, `pnpm typecheck` y `pnpm test`.
- [ ] Respeta las capas y el filtro por empresa activa (si toca el backend).
- [ ] No tiene secretos; las variables nuevas están en `.env.example`.
- [ ] Los textos para el usuario están en español y en lenguaje simple.
- [ ] Si cambió algo que describe un documento o un `AGENTS.md`, se actualizó en el mismo PR.
- [ ] El PR usa la plantilla y cita los requerimientos.
- [ ] Alguien más lo revisó y el CI está en verde.
