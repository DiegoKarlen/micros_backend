# Cómo contribuir a MICROS 2.0

Antes de empezar, leé [AGENTS.md](AGENTS.md): tiene las reglas obligatorias. Este archivo explica el día a día.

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
   ```

4. Esperá el check **`ci-v2`** en verde y la revisión de la otra persona. No se mergea un PR propio sin revisión.

### Qué revisa el CI

`.github/workflows/ci-v2.yml` corre en cada PR: lint y formato, typecheck, unit tests con cobertura (80 % de líneas y ramas en backend y shared), integration tests contra MySQL 8, `pnpm audit` (vulnerabilidades altas), gitleaks (secretos) y la trazabilidad. El job `ci-v2` junta todos: es el que tiene que estar en verde. La tabla con cada job y cómo correrlo local está en [AGENTS.md](AGENTS.md#ci).

En cada PR, el job `traceability` deja como artefacto `traceability.md`, con qué archivos de test cubren cada código de requerimiento. Local se genera con `pnpm traceability`.

Dependabot abre PRs semanales para las dependencias de `codigo/` y para las acciones de GitHub. Expo, React Native y jest-expo no los actualiza Dependabot: se actualizan con `npx expo install --fix` cuando se cambia de SDK.

## 5. Definition of Done

Está en [AGENTS.md](AGENTS.md#definition-of-done) y en la plantilla del PR. Si un punto no se cumple, el PR no se mergea.

## 6. Si usás un asistente de IA

Pedile que lea `proyecto-actualizado/codigo/AGENTS.md` y el `AGENTS.md` de la carpeta en la que va a trabajar antes de escribir código. Claude Code los lee solo (por los `CLAUDE.md`), y Copilot por `.github/copilot-instructions.md`. Lo que escribe el asistente se revisa igual que lo que escribe una persona.
