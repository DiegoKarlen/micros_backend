# database

MySQL 8 local para desarrollar MICROS 2.0.

## Levantar la base

```bash
cp .env.example .env        # y cambiar la contraseña
docker compose up -d
```

Queda en `localhost:3308` (el 3307 lo usa la versión 1, así pueden correr las dos a la vez).

## Comandos útiles

- `docker compose ps`: ver si está arriba y sana.
- `docker compose down`: apagarla (los datos quedan en el volumen `micros2-mysql-data`).
- `docker compose down -v`: apagarla **y borrar los datos**. Solo en desarrollo.

## Esquema y datos de ejemplo

El esquema (Prisma), las migraciones y los datos de ejemplo están en `../backend/prisma`. Con la base levantada, desde `backend/`:

```bash
pnpm db:migrate   # crea las tablas
pnpm db:seed      # carga la empresa de ejemplo
```

Los comandos y las reglas están en `../backend/AGENTS.md`.
