# Runner propio del CI (micros-local)

El CI corre en la PC de Diego, en un contenedor de Docker con el runner oficial de GitHub. Si la PC o Docker Desktop están apagados, los jobs quedan en cola hasta que se prendan. Los PR de Fernando también corren acá.

Los workflows usan `runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}`: con la variable del repo `CI_RUNNER` en `micros-local` corren en este runner; sin ella, en los de GitHub.

## Armarlo (una vez)

1. En Docker Desktop → Settings → General, tildá «Start Docker Desktop when you sign in to your computer».
2. Sacá un token de registro (vence en una hora; no se guarda en ningún lado):

   ```bash
   export RUNNER_TOKEN=$(gh api -X POST repos/DiegoKarlen/micros_backend/actions/runners/registration-token -q .token)
   ```

3. Desde la raíz del repo:

   ```bash
   docker compose -f .github/runner/compose.yaml up -d --build
   ```

   El Dockerfile baja el runner y verifica su sha256 contra el que publica GitHub. Para otra versión, cambiá `RUNNER_VERSION` y `RUNNER_SHA256`.

4. En GitHub → Settings → Secrets and variables → Actions → Variables, creá `CI_RUNNER` con `micros-local`.

Queda con `restart: unless-stopped`: arranca solo cada vez que arranca Docker Desktop.

## Ver qué hace

```bash
docker logs -f micros-ci-runner
```

## Sacarlo

```bash
docker compose -f .github/runner/compose.yaml down -v
```

Después borrá el runner en GitHub → Settings → Actions → Runners, y la variable `CI_RUNNER` para volver a los runners de GitHub.

## Riesgo

Lo que corre el CI corre en esta PC: el código de cada PR y las librerías que instala. El contenedor tiene acceso a Docker (para levantar MySQL), y eso equivale a controlar Docker en la PC. El repo es privado: solo corren PRs de Diego, de Fernando y de Dependabot.
