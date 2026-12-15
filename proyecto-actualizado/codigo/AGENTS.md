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

## Comandos

Desde `codigo/`, con la versión de Node de `.nvmrc` y pnpm (`corepack enable`):

```bash
pnpm install         # instala todo el monorepo
pnpm lint            # ESLint en todos los paquetes
pnpm typecheck       # TypeScript en todos los paquetes
pnpm test            # tests de todos los paquetes y de scripts/
pnpm test:coverage   # tests con cobertura (mínimo 80 % de líneas y ramas en backend y shared)
pnpm format          # Prettier
pnpm traceability    # genera traceability.md: qué tests cubren cada código de requerimiento
pnpm --filter @micros/backend dev    # levanta la API
pnpm --filter @micros/frontend dev   # levanta la web
pnpm --filter @micros/app start      # levanta Metro para la app
```

Antes de dar algo por terminado tienen que pasar `pnpm lint`, `pnpm format:check`, `pnpm typecheck` y `pnpm test:coverage`.

## CI

Cada PR corre `.github/workflows/ci-v2.yml`. El check que tiene que estar en verde para mergear es **`ci-v2`**, que junta a todos los demás:

| Job                 | Qué revisa                                                               | Cómo correrlo local (desde `codigo/`)                                                  |
| ------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `lint`              | ESLint y formato de Prettier                                             | `pnpm lint` y `pnpm format:check`                                                      |
| `typecheck`         | TypeScript en todos los paquetes                                         | `pnpm typecheck`                                                                       |
| `unit tests`        | Tests con cobertura; backend y shared necesitan 80 % de líneas y ramas   | `pnpm test:coverage` y `node --test "scripts/*.test.mjs"`                              |
| `integration tests` | Tests del backend contra MySQL 8 (desde la Fase 2)                       | `pnpm --filter @micros/backend test:integration`, con la base de `database/` levantada |
| `audit`             | Dependencias con vulnerabilidades altas o críticas                       | `pnpm audit --audit-level high`                                                        |
| `secrets`           | gitleaks busca claves o contraseñas en los commits                       | `gitleaks git` (si lo tenés instalado)                                                 |
| `traceability`      | Que el PR cite requerimientos, y el reporte de qué tests cubren cada uno | `pnpm traceability`                                                                    |

Si el PR no toca `proyecto-actualizado/codigo/`, los jobs de código se saltean y `ci-v2` pasa igual. `secrets` y `traceability` corren siempre.

**Regla de trazabilidad:** el título o el cuerpo del PR tiene que citar al menos un código de requerimiento (`V-02`, `RN-08`, `RNF-19`…). La única excepción: si el título empieza con `chore`, `ci`, `docs`, `build` o `refactor` y no implementa ningún requerimiento, el cuerpo lleva la línea `Requerimientos: ninguno`. Los comentarios de la plantilla no cuentan.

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
- [ ] Cada criterio tiene su test con el código en el nombre, y los tests pasan.
- [ ] Pasan `pnpm lint`, `pnpm typecheck` y `pnpm test`.
- [ ] Respeta las capas y el filtro por empresa activa (si toca el backend).
- [ ] No tiene secretos; las variables nuevas están en `.env.example`.
- [ ] Los textos para el usuario están en español y en lenguaje simple.
- [ ] Si cambió algo que describe un documento o un `AGENTS.md`, se actualizó en el mismo PR.
- [ ] El PR usa la plantilla y cita los requerimientos.
- [ ] Alguien más lo revisó y el CI está en verde.
