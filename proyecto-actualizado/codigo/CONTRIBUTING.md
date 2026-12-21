# Cómo contribuir a MICROS 2.0

Antes de empezar, leé [AGENTS.md](AGENTS.md): tiene las reglas obligatorias. Este archivo explica el día a día.

Si trabajás en paralelo con otra persona, leé también [TRABAJO-EN-PARALELO.md](TRABAJO-EN-PARALELO.md): quién toca cada carpeta, los archivos compartidos y las tareas asignadas.

## 1. Levantar el entorno

Necesitás:

- **Node** en la versión de [.nvmrc](.nvmrc) (`nvm use` o `fnm use`).
- **pnpm**: viene con Node, se activa con `corepack enable`.
- **Docker**, para la base de datos.

```bash
cd proyecto-actualizado/codigo
pnpm install

# Base de datos (MySQL 8 en el puerto 3308)
cd database && cp .env.example .env && docker compose up -d && cd ..

# Backend
cp backend/.env.example backend/.env
pnpm --filter @micros/backend dev

# Web
pnpm --filter @micros/frontend dev

# App del celular (Metro)
pnpm --filter @micros/app start
```

Para ver que todo anda: `pnpm lint`, `pnpm typecheck` y `pnpm test`.

## 2. Ramas

- Nunca se trabaja directo en `main`: todo entra por PR.
- Una rama por cambio, creada desde `main` actualizado:
  - `feat/<tema>` para algo nuevo (`feat/start-trip`)
  - `fix/<tema>` para un error (`fix/absence-deadline`)
  - `chore/<tema>`, `docs/<tema>`, `test/<tema>`, `refactor/<tema>` para lo demás
- Nombres de ramas en inglés y en minúsculas, con guiones.

## 3. Commits

Con [Conventional Commits](https://www.conventionalcommits.org/es/v1.0.0/): `tipo(alcance): descripción`.

```
feat(backend): start a trip (V-01)
fix(app): keep the location queue after a restart (V-07)
test(backend): cover company isolation for vehicles (RN-08)
```

Alcances: `backend`, `frontend`, `app`, `shared`, `database`, `docs`.

## 4. Armar un PR

1. Que sea chico: una sola cosa. Si pasa de ~400 líneas cambiadas (sin contar lockfiles), probablemente conviene partirlo.
2. Completá la plantilla: qué requerimientos implementa (códigos de los docs 3, 5 y 6), qué tests agregaste y el checklist de la Definition of Done.
   - El CI exige al menos un código en el título o el cuerpo (por ejemplo `V-02`).
   - Si el título empieza con `chore`, `ci`, `docs`, `build` o `refactor` y no implementa ningún requerimiento, dejá la línea `Requerimientos: ninguno` de la plantilla.
3. Antes de subirlo, desde `codigo/`:

   ```bash
   pnpm lint && pnpm format:check && pnpm typecheck && pnpm test:coverage
   pnpm --filter @micros/backend test:coverage:all   # con la base de database/ levantada
   node scripts/mutation-changed.mjs origin/main      # si tocaste services, lib o shared
   ```

4. Esperá el check **`ci-v2`** en verde y la revisión de la otra persona. No se mergea un PR propio sin revisión.

### Qué revisa el CI

`.github/workflows/ci-v2.yml` corre en cada PR: lint y formato, typecheck, unit tests con cobertura (90 % de líneas y ramas en shared), integration tests contra MySQL 8 con la cobertura del backend (90 % de líneas y ramas sumando unitarios e integración, y que no baje respecto de `main`), mutation testing de lo que cambia el PR (80 %), `pnpm audit` (vulnerabilidades altas), gitleaks (secretos) y la trazabilidad. El job `ci-v2` junta todos: es el que tiene que estar en verde. La tabla con cada job y cómo correrlo local está en [AGENTS.md](AGENTS.md#ci).

En cada PR, el job `traceability` deja como artefacto `traceability.md`, con qué archivos de test cubren cada código de requerimiento. Local se genera con `pnpm traceability`.

Dependabot abre PRs semanales para las dependencias de `codigo/` y para las acciones de GitHub. Expo, React Native y jest-expo no los actualiza Dependabot: se actualizan con `npx expo install --fix` cuando se cambia de SDK.

### Qué es un test válido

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

## 5. Definition of Done

Está en [AGENTS.md](AGENTS.md#definition-of-done) y en la plantilla del PR. Si un punto no se cumple, el PR no se mergea.

## 6. Si usás un asistente de IA

Pedile que lea `proyecto-actualizado/codigo/AGENTS.md` y el `AGENTS.md` de la carpeta en la que va a trabajar antes de escribir código. Claude Code los lee solo (por los `CLAUDE.md`), y Copilot por `.github/copilot-instructions.md`. Lo que escribe el asistente se revisa igual que lo que escribe una persona.
