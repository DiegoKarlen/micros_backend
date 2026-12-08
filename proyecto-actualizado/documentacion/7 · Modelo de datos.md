# 7 · Modelo de datos

8 de diciembre de 2026 · Documento técnico. Sale de los documentos 1 a 6 y todavía no está programado.

## Para qué sirve

Define todas las tablas de la base de datos de la versión 1, sus campos y cómo se relacionan, antes de escribir código. Cada tabla cita entre paréntesis las funcionalidades (documento 3) y las reglas (documento 5) que la necesitan. Al final hay una tabla de control con la tabla que corresponde a cada módulo.

## Convenciones

- **Base:** MySQL 8, con Prisma como hoy (D-14, API propia).
- **Nombres:** tablas y campos en español, en singular y en minúscula con guion bajo (`viaje_pasajero`). Las fechas terminan en `_en` (con hora) o son `fecha`, `desde`, `hasta` (sin hora).
- **Claves:** cada tabla tiene `id` autoincremental, salvo las que se identifican por otra clave (por ejemplo, `parametro` por `clave`). Las claves foráneas terminan en `_id`.
- **Empresa:** toda tabla con datos de una empresa tiene `empresa_id`, directo o a través de su tabla madre. Así se cumple el aislamiento entre empresas (RN-08).
- **Bajas lógicas:** nada de lo dado de alta se borra. Se marca con `activo`, `estado` o `baja_en` (RN-71).
- **Fechas y horas:** se guardan en UTC. "Hoy", los horarios y los vencimientos se calculan con la zona horaria de la empresa (RNF-19).
- **Sin señal:** lo que manda el celular del conductor (inicio de viaje, marcas, ubicaciones) lleva un `id_cliente` único, para que un reintento no duplique nada (V-07, V-13).

## Diagrama general

Muestra todas las tablas, con su clave y sus claves foráneas, agrupadas por área. Para que se pueda leer, no dibuja las relaciones con `usuario` ni con `empresa`, que llegan a casi todas las tablas, ni las de auditoría (`creado_por`, `registrado_por`, etc.). Esas se ven en el diagrama de cada área y en las tablas de campos.

```mermaid
erDiagram
  usuario {
    bigint id PK
    bigint empresa_activa_id FK
  }
  sesion {
    bigint id PK
    bigint usuario_id FK
    bigint dispositivo_id FK
  }
  dispositivo {
    bigint id PK
    bigint usuario_id FK
  }
  token_recuperacion {
    bigint id PK
    bigint usuario_id FK
  }
  intento_ingreso {
    bigint id PK
  }
  terminos_version {
    bigint id PK
  }
  consentimiento {
    bigint id PK
    bigint usuario_id FK
    bigint terminos_version_id FK
  }
  empresa {
    bigint id PK
  }
  vinculo_empresa {
    bigint id PK
    bigint usuario_id FK
    bigint empresa_id FK
  }
  invitacion {
    bigint id PK
    bigint empresa_id FK
    bigint pasajero_id FK
  }
  vehiculo {
    bigint id PK
    bigint empresa_id FK
    bigint conductor_habitual_id FK
  }
  destino {
    bigint id PK
    bigint empresa_id FK
  }
  familia {
    bigint id PK
    bigint empresa_id FK
  }
  pasajero {
    bigint id PK
    bigint empresa_id FK
    bigint familia_id FK
    bigint destino_id FK
  }
  familiar {
    bigint id PK
    bigint usuario_id FK
    bigint pasajero_id FK
  }
  domicilio {
    bigint id PK
    bigint familia_id FK
  }
  domicilio_cambio {
    bigint id PK
    bigint domicilio_id FK
  }
  plan_semanal {
    bigint id PK
    bigint pasajero_id FK
    bigint domicilio_id FK
    bigint destino_id FK
  }
  domicilio_por_fecha {
    bigint id PK
    bigint pasajero_id FK
    bigint domicilio_id FK
  }
  ausencia {
    bigint id PK
    bigint pasajero_id FK
  }
  recorrido {
    bigint id PK
    bigint empresa_id FK
    bigint vehiculo_id FK
    bigint conductor_id FK
    bigint pareja_id FK
  }
  recorrido_destino {
    bigint id PK
    bigint recorrido_id FK
    bigint destino_id FK
  }
  parada {
    bigint id PK
    bigint recorrido_id FK
  }
  asignacion {
    bigint id PK
    bigint recorrido_id FK
    bigint pasajero_id FK
  }
  parada_pasajero {
    bigint id PK
    bigint parada_id FK
    bigint pasajero_id FK
    bigint domicilio_id FK
  }
  viaje {
    bigint id PK
    bigint empresa_id FK
    bigint recorrido_id FK
    bigint conductor_id FK
    bigint vehiculo_id FK
  }
  viaje_parada {
    bigint id PK
    bigint viaje_id FK
    bigint parada_id FK
    bigint destino_id FK
  }
  viaje_pasajero {
    bigint id PK
    bigint viaje_id FK
    bigint pasajero_id FK
    bigint parada_casa_id FK
    bigint parada_destino_id FK
  }
  marca {
    bigint id PK
    bigint viaje_pasajero_id FK
    bigint usuario_id FK
    bigint corrige_marca_id FK
  }
  ubicacion {
    bigint id PK
    bigint viaje_id FK
  }
  aviso {
    bigint id PK
    bigint usuario_id FK
    bigint empresa_id FK
    bigint pasajero_id FK
    bigint viaje_id FK
    bigint mensaje_id FK
  }
  envio_push {
    bigint id PK
    bigint aviso_id FK
    bigint dispositivo_id FK
  }
  preferencia_aviso {
    bigint usuario_id PK
    enum tipo PK
  }
  mensaje {
    bigint id PK
    bigint empresa_id FK
    bigint autor_id FK
    bigint recorrido_id FK
    bigint destino_id FK
    bigint pasajero_id FK
    bigint respuesta_a_id FK
  }
  mensaje_destinatario {
    bigint mensaje_id PK
    bigint usuario_id PK
  }
  mensaje_rapido {
    bigint id PK
    bigint empresa_id FK
  }
  configuracion_cuotas {
    bigint empresa_id PK
  }
  cuota_pago {
    bigint id PK
    bigint familia_id FK
  }
  franja {
    bigint id PK
  }
  membresia_mes {
    bigint id PK
    bigint empresa_id FK
    bigint franja_id FK
  }
  membresia_pago {
    bigint id PK
    bigint membresia_mes_id FK
  }
  parametro {
    varchar clave PK
  }
  registro_cambio {
    bigint id PK
    bigint empresa_id FK
    bigint usuario_id FK
  }
  dispositivo ||--o{ sesion : "dispositivo_id"
  terminos_version ||--o{ consentimiento : "terminos_version_id"
  pasajero ||--o{ invitacion : "pasajero_id"
  familia ||--o{ pasajero : "familia_id"
  destino ||--o{ pasajero : "destino_id"
  pasajero ||--o{ familiar : "pasajero_id"
  familia ||--o{ domicilio : "familia_id"
  domicilio ||--o{ domicilio_cambio : "domicilio_id"
  pasajero ||--o{ plan_semanal : "pasajero_id"
  domicilio ||--o{ plan_semanal : "domicilio_id"
  destino ||--o{ plan_semanal : "destino_id"
  pasajero ||--o{ domicilio_por_fecha : "pasajero_id"
  domicilio ||--o{ domicilio_por_fecha : "domicilio_id"
  pasajero ||--o{ ausencia : "pasajero_id"
  vehiculo ||--o{ recorrido : "vehiculo_id"
  recorrido ||--o{ recorrido : "pareja_id"
  recorrido ||--o{ recorrido_destino : "recorrido_id"
  destino ||--o{ recorrido_destino : "destino_id"
  recorrido ||--o{ parada : "recorrido_id"
  recorrido ||--o{ asignacion : "recorrido_id"
  pasajero ||--o{ asignacion : "pasajero_id"
  parada ||--o{ parada_pasajero : "parada_id"
  pasajero ||--o{ parada_pasajero : "pasajero_id"
  domicilio ||--o{ parada_pasajero : "domicilio_id"
  recorrido ||--o{ viaje : "recorrido_id"
  vehiculo ||--o{ viaje : "vehiculo_id"
  viaje ||--o{ viaje_parada : "viaje_id"
  parada ||--o{ viaje_parada : "parada_id"
  destino ||--o{ viaje_parada : "destino_id"
  viaje ||--o{ viaje_pasajero : "viaje_id"
  pasajero ||--o{ viaje_pasajero : "pasajero_id"
  viaje_parada ||--o{ viaje_pasajero : "parada_casa_id"
  viaje_parada ||--o{ viaje_pasajero : "parada_destino_id"
  viaje_pasajero ||--o{ marca : "viaje_pasajero_id"
  marca ||--o{ marca : "corrige_marca_id"
  viaje ||--o{ ubicacion : "viaje_id"
  pasajero ||--o{ aviso : "pasajero_id"
  viaje ||--o{ aviso : "viaje_id"
  mensaje ||--o{ aviso : "mensaje_id"
  aviso ||--o{ envio_push : "aviso_id"
  dispositivo ||--o{ envio_push : "dispositivo_id"
  recorrido ||--o{ mensaje : "recorrido_id"
  destino ||--o{ mensaje : "destino_id"
  pasajero ||--o{ mensaje : "pasajero_id"
  mensaje ||--o{ mensaje : "respuesta_a_id"
  mensaje ||--o{ mensaje_destinatario : "mensaje_id"
  familia ||--o{ cuota_pago : "familia_id"
  franja ||--o{ membresia_mes : "franja_id"
  membresia_mes ||--o{ membresia_pago : "membresia_mes_id"
```

En los diagramas, PK marca la clave primaria, FK una clave foránea, y cada línea une "uno" (la barra) con "muchos" (la pata de gallo). GitHub los dibuja solos.

## Conceptos nuevos que aparecen en el modelo

- **Familia:** agrupa a los hermanos. Comparten domicilios, responsables y cuota (C-02, F-16). No es una pantalla nueva: se crea sola cuando la empresa da de alta un pasajero con un responsable nuevo, y se reutiliza cuando el responsable ya tiene otro hijo en la empresa.
- **Foto del viaje:** al iniciar, el viaje copia sus paradas y pasajeros en `viaje_parada` y `viaje_pasajero` (RN-41). Por eso un cambio del recorrido no afecta un viaje en curso, y el historial queda fiel.
- **Marca:** cada toque del conductor que se ejecuta queda en `marca`, incluidas las correcciones. El estado actual del pasajero queda en `viaje_pasajero.estado`.
- **Un solo viaje en curso por recorrido:** lo garantiza la base con el campo `en_curso_recorrido_id`, que es único y solo tiene valor mientras el viaje está en curso (V-03).

## Tablas por área
### 1. Cuentas y acceso

```mermaid
erDiagram
  usuario {
    bigint id PK
    varchar email
    varchar password_hash
    varchar nombre
    varchar apellido
    varchar telefono
    varchar google_sub
    varchar apple_sub
    boolean es_admin_sistema
    bigint empresa_activa_id FK
    smallint minutos_llegando
    enum estado
    datetime borrado_en
    datetime creado_en
  }
  sesion {
    bigint id PK
    bigint usuario_id FK
    char familia_token
    char token_hash
    datetime expira_en
    datetime revocada_en
    bigint dispositivo_id FK
    datetime creado_en
  }
  dispositivo {
    bigint id PK
    bigint usuario_id FK
    varchar token_push
    enum plataforma
    datetime ultimo_uso_en
    datetime creado_en
  }
  token_recuperacion {
    bigint id PK
    bigint usuario_id FK
    char token_hash
    datetime expira_en
    datetime usado_en
    datetime creado_en
  }
  intento_ingreso {
    bigint id PK
    varchar email
    varchar ip
    boolean exitoso
    datetime creado_en
  }
  terminos_version {
    bigint id PK
    enum tipo
    varchar version
    varchar url
    datetime publicada_en
    bigint publicada_por FK
  }
  consentimiento {
    bigint id PK
    bigint usuario_id FK
    bigint terminos_version_id FK
    datetime aceptado_en
  }
  usuario ||--o{ sesion : "usuario_id"
  dispositivo ||--o{ sesion : "dispositivo_id"
  usuario ||--o{ dispositivo : "usuario_id"
  usuario ||--o{ token_recuperacion : "usuario_id"
  usuario ||--o{ consentimiento : "usuario_id"
  terminos_version ||--o{ consentimiento : "terminos_version_id"
```

#### usuario

Una persona, con una sola cuenta por email (RN-74).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| email | VARCHAR(190) | Único |
| password_hash | VARCHAR(255) | Nulo si solo entra con Google o Apple |
| nombre | VARCHAR(80) |  |
| apellido | VARCHAR(80) |  |
| telefono | VARCHAR(30) |  |
| google_sub | VARCHAR(64) | Único, nulo |
| apple_sub | VARCHAR(64) | Único, nulo |
| es_admin_sistema | BOOLEAN | Administrador del sistema |
| empresa_activa_id | BIGINT | → empresa. Última empresa elegida (A-04) |
| minutos_llegando | SMALLINT | 5 por defecto (F-13) |
| estado | ENUM | ACTIVO, BORRADO (borrado lógico, RN-07) |
| borrado_en | DATETIME |  |
| creado_en | DATETIME | Fecha de alta |

#### sesion

Sesión con renovación y detección de robo (A-06).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| usuario_id | BIGINT | → usuario |
| familia_token | CHAR(36) | Agrupa las renovaciones de una misma sesión |
| token_hash | CHAR(64) | Único. Hash del token de renovación |
| expira_en | DATETIME |  |
| revocada_en | DATETIME |  |
| dispositivo_id | BIGINT | → dispositivo, nulo |
| creado_en | DATETIME | Fecha de alta |

#### dispositivo

Celular o navegador con su token de push (A-12).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| usuario_id | BIGINT | → usuario |
| token_push | VARCHAR(255) | Único |
| plataforma | ENUM | ANDROID, IOS, WEB |
| ultimo_uso_en | DATETIME |  |
| creado_en | DATETIME | Fecha de alta |

#### token_recuperacion

Link de recuperar contraseña: un uso, 1 hora (A-08).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| usuario_id | BIGINT | → usuario |
| token_hash | CHAR(64) | Único |
| expira_en | DATETIME |  |
| usado_en | DATETIME |  |
| creado_en | DATETIME | Fecha de alta |

#### intento_ingreso

Para el bloqueo por intentos (A-07).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| email | VARCHAR(190) |  |
| ip | VARCHAR(45) |  |
| exitoso | BOOLEAN |  |
| creado_en | DATETIME | Fecha de alta |

**Índices:** (email, creado_en); (ip, creado_en).

#### terminos_version

Versiones publicadas de términos, privacidad y consentimiento (P-19).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| tipo | ENUM | TERMINOS, PRIVACIDAD, CONSENTIMIENTO |
| version | VARCHAR(20) |  |
| url | VARCHAR(255) | Texto publicado |
| publicada_en | DATETIME |  |
| publicada_por | BIGINT | → usuario |

#### consentimiento

Quién aceptó qué versión y cuándo (F-02, RN-72).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| usuario_id | BIGINT | → usuario |
| terminos_version_id | BIGINT | → terminos_version |
| aceptado_en | DATETIME |  |

**Índices:** Único (usuario_id, terminos_version_id).

### 2. Empresa

```mermaid
erDiagram
  empresa {
    bigint id PK
    varchar nombre
    char pais
    varchar zona_horaria
    varchar identificacion_fiscal
    varchar contacto_nombre
    varchar contacto_telefono
    varchar contacto_email
    enum estado
    date prueba_hasta
    datetime suspendida_en
    boolean cuotas_activo
    datetime creado_en
  }
  vinculo_empresa {
    bigint id PK
    bigint usuario_id FK
    bigint empresa_id FK
    enum rol
    enum estado
    datetime baja_en
    datetime creado_en
  }
  invitacion {
    bigint id PK
    bigint empresa_id FK
    enum rol
    bigint pasajero_id FK
    varchar nombre
    varchar celular
    varchar email
    char token_hash
    bigint invitado_por FK
    datetime expira_en
    datetime usada_en
    bigint usada_por FK
    datetime cancelada_en
    datetime creado_en
  }
  vehiculo {
    bigint id PK
    bigint empresa_id FK
    varchar matricula
    smallint lugares
    bigint conductor_habitual_id FK
    boolean activo
    datetime creado_en
  }
  destino {
    bigint id PK
    bigint empresa_id FK
    varchar nombre
    varchar direccion
    decimal lat
    decimal lng
    boolean activo
    datetime creado_en
  }
  empresa ||--o{ vinculo_empresa : "empresa_id"
  empresa ||--o{ invitacion : "empresa_id"
  empresa ||--o{ vehiculo : "empresa_id"
  empresa ||--o{ destino : "empresa_id"
```

#### empresa

La cuenta de una empresa de transporte (o conductor independiente).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| nombre | VARCHAR(120) |  |
| pais | CHAR(2) | Código ISO |
| zona_horaria | VARCHAR(50) | Ej. America/Montevideo (RNF-19) |
| identificacion_fiscal | VARCHAR(30) | Única por país, nula |
| contacto_nombre | VARCHAR(120) |  |
| contacto_telefono | VARCHAR(30) |  |
| contacto_email | VARCHAR(190) |  |
| estado | ENUM | EN_PRUEBA, ACTIVA, SUSPENDIDA, BAJA (P-02) |
| prueba_hasta | DATE | Fin del período de prueba (P-14) |
| suspendida_en | DATETIME |  |
| cuotas_activo | BOOLEAN | Módulo de mensualidades, apagado por defecto (C-01) |
| creado_en | DATETIME | Fecha de alta |

**Índices:** Único (pais, identificacion_fiscal).

#### vinculo_empresa

Rol de un usuario en una empresa: administrador o conductor (A-02).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| usuario_id | BIGINT | → usuario |
| empresa_id | BIGINT | → empresa |
| rol | ENUM | ADMIN, CONDUCTOR |
| estado | ENUM | ACTIVO, BAJA |
| baja_en | DATETIME |  |
| creado_en | DATETIME | Fecha de alta |

**Índices:** Único (usuario_id, empresa_id, rol).

#### invitacion

Link de invitación de un uso, 7 días (A-01, RN-02).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| empresa_id | BIGINT | → empresa |
| rol | ENUM | ADMIN, CONDUCTOR, RESPONSABLE, AUTORIZADO |
| pasajero_id | BIGINT | → pasajero. Solo RESPONSABLE y AUTORIZADO |
| nombre | VARCHAR(120) | A quién se invita |
| celular | VARCHAR(30) |  |
| email | VARCHAR(190) | Nulo |
| token_hash | CHAR(64) | Único |
| invitado_por | BIGINT | → usuario |
| expira_en | DATETIME |  |
| usada_en | DATETIME |  |
| usada_por | BIGINT | → usuario |
| cancelada_en | DATETIME |  |
| creado_en | DATETIME | Fecha de alta |

#### vehiculo

Vehículo de la empresa (E-03).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| empresa_id | BIGINT | → empresa |
| matricula | VARCHAR(20) | Única en la empresa |
| lugares | SMALLINT | Capacidad (R-10) |
| conductor_habitual_id | BIGINT | → usuario, nulo |
| activo | BOOLEAN | Se desactiva, no se borra (RN-33) |
| creado_en | DATETIME | Fecha de alta |

#### destino

Escuela o club, elegido en el mapa (R-14).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| empresa_id | BIGINT | → empresa |
| nombre | VARCHAR(120) |  |
| direccion | VARCHAR(255) |  |
| lat | DECIMAL(9,6) |  |
| lng | DECIMAL(9,6) |  |
| activo | BOOLEAN | RN-33 |
| creado_en | DATETIME | Fecha de alta |

### 3. Pasajeros y familias

```mermaid
erDiagram
  familia {
    bigint id PK
    bigint empresa_id FK
    varchar nombre
    tinyint dia_vencimiento_cuota
    datetime creado_en
  }
  pasajero {
    bigint id PK
    bigint empresa_id FK
    bigint familia_id FK
    varchar nombre
    varchar apellido
    varchar documento
    enum estado
    bigint destino_id FK
    boolean viaja_ida
    boolean viaja_vuelta
    datetime activado_en
    datetime baja_en
    datetime creado_en
  }
  familiar {
    bigint id PK
    bigint usuario_id FK
    bigint pasajero_id FK
    enum tipo
    bigint invitado_por FK
    datetime baja_en
    datetime creado_en
  }
  domicilio {
    bigint id PK
    bigint familia_id FK
    varchar nombre_corto
    varchar direccion
    decimal lat
    decimal lng
    boolean activo
    bigint creado_por FK
    datetime creado_en
  }
  domicilio_cambio {
    bigint id PK
    bigint domicilio_id FK
    varchar direccion
    decimal lat
    decimal lng
    bigint solicitado_por FK
    enum estado
    bigint resuelto_por FK
    datetime resuelto_en
    datetime creado_en
  }
  plan_semanal {
    bigint id PK
    bigint pasajero_id FK
    tinyint dia_semana
    enum sentido
    bigint domicilio_id FK
    bigint destino_id FK
  }
  domicilio_por_fecha {
    bigint id PK
    bigint pasajero_id FK
    date fecha
    enum sentido
    bigint domicilio_id FK
    bigint creado_por FK
    datetime cancelado_en
    datetime creado_en
  }
  ausencia {
    bigint id PK
    bigint pasajero_id FK
    date desde
    date hasta
    enum sentido
    enum origen
    bigint creada_por FK
    datetime cancelada_en
    datetime creado_en
  }
  familia ||--o{ pasajero : "familia_id"
  pasajero ||--o{ familiar : "pasajero_id"
  familia ||--o{ domicilio : "familia_id"
  domicilio ||--o{ domicilio_cambio : "domicilio_id"
  pasajero ||--o{ plan_semanal : "pasajero_id"
  domicilio ||--o{ plan_semanal : "domicilio_id"
  pasajero ||--o{ domicilio_por_fecha : "pasajero_id"
  domicilio ||--o{ domicilio_por_fecha : "domicilio_id"
  pasajero ||--o{ ausencia : "pasajero_id"
```

#### familia

Agrupa a los hermanos: comparten domicilios, responsables y cuota (C-02).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| empresa_id | BIGINT | → empresa |
| nombre | VARCHAR(120) | Ej. "Familia Pérez" |
| dia_vencimiento_cuota | TINYINT | Nulo: usa el de la empresa (C-02) |
| creado_en | DATETIME | Fecha de alta |

#### pasajero

Quien viaja (E-04).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| empresa_id | BIGINT | → empresa |
| familia_id | BIGINT | → familia |
| nombre | VARCHAR(80) |  |
| apellido | VARCHAR(80) |  |
| documento | VARCHAR(30) | Nulo hasta que lo carga la familia. Único en la empresa (RN-20) |
| estado | ENUM | ESPERANDO_FAMILIA, LISTO, BAJA (E-12) |
| destino_id | BIGINT | → destino. Destino por defecto |
| viaja_ida | BOOLEAN |  |
| viaja_vuelta | BOOLEAN |  |
| activado_en | DATETIME | Cuenta para la franja (RN-10) |
| baja_en | DATETIME | RN-14 |
| creado_en | DATETIME | Fecha de alta |

**Índices:** Único (empresa_id, documento).

#### familiar

Responsable o autorizado de un pasajero (F-14, E-07).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| usuario_id | BIGINT | → usuario |
| pasajero_id | BIGINT | → pasajero |
| tipo | ENUM | RESPONSABLE, AUTORIZADO |
| invitado_por | BIGINT | → usuario |
| baja_en | DATETIME | Quitar un autorizado |
| creado_en | DATETIME | Fecha de alta |

**Índices:** Único (usuario_id, pasajero_id).

#### domicilio

Domicilio de la familia, con nombre corto (E-05).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| familia_id | BIGINT | → familia |
| nombre_corto | VARCHAR(40) | Ej. "Casa de mamá" |
| direccion | VARCHAR(255) |  |
| lat | DECIMAL(9,6) |  |
| lng | DECIMAL(9,6) |  |
| activo | BOOLEAN |  |
| creado_por | BIGINT | → usuario |
| creado_en | DATETIME | Fecha de alta |

#### domicilio_cambio

Cambio de un domicilio en uso, esperando que la empresa lo acepte (E-14, RN-23).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| domicilio_id | BIGINT | → domicilio |
| direccion | VARCHAR(255) | Nueva |
| lat | DECIMAL(9,6) |  |
| lng | DECIMAL(9,6) |  |
| solicitado_por | BIGINT | → usuario |
| estado | ENUM | PENDIENTE, ACEPTADO, RECHAZADO |
| resuelto_por | BIGINT | → usuario |
| resuelto_en | DATETIME |  |
| creado_en | DATETIME | Fecha de alta |

#### plan_semanal

Por día y sentido, domicilio y destino (R-09, RN-24).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| pasajero_id | BIGINT | → pasajero |
| dia_semana | TINYINT | 1 (lunes) a 7 |
| sentido | ENUM | IDA, VUELTA |
| domicilio_id | BIGINT | → domicilio |
| destino_id | BIGINT | → destino |

**Índices:** Único (pasajero_id, dia_semana, sentido).

#### domicilio_por_fecha

"Mañana va a lo de la abuela" (F-19, RN-27).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| pasajero_id | BIGINT | → pasajero |
| fecha | DATE |  |
| sentido | ENUM | IDA, VUELTA |
| domicilio_id | BIGINT | → domicilio |
| creado_por | BIGINT | → usuario |
| cancelado_en | DATETIME |  |
| creado_en | DATETIME | Fecha de alta |

**Índices:** (pasajero_id, fecha).

#### ausencia

No viaja hoy, mañana o un rango (F-11, R-11, RN-46).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| pasajero_id | BIGINT | → pasajero |
| desde | DATE |  |
| hasta | DATE |  |
| sentido | ENUM | IDA, VUELTA, AMBOS |
| origen | ENUM | FAMILIA, EMPRESA |
| creada_por | BIGINT | → usuario |
| cancelada_en | DATETIME |  |
| creado_en | DATETIME | Fecha de alta |

**Índices:** (pasajero_id, desde, hasta).

### 4. Recorridos

```mermaid
erDiagram
  recorrido {
    bigint id PK
    bigint empresa_id FK
    varchar nombre
    enum sentido
    tinyint dias_semana
    time hora_salida
    bigint vehiculo_id FK
    bigint conductor_id FK
    bigint pareja_id FK
    enum estado
    tinyint paso_asistente
    datetime creado_en
  }
  recorrido_destino {
    bigint id PK
    bigint recorrido_id FK
    bigint destino_id FK
    smallint orden
    time hora_entrada
    time hora_salida
  }
  parada {
    bigint id PK
    bigint recorrido_id FK
    smallint orden
    varchar nombre
    varchar direccion
    decimal lat
    decimal lng
    smallint minutos_desde_salida
    boolean manual
    boolean activa
    datetime creado_en
  }
  asignacion {
    bigint id PK
    bigint recorrido_id FK
    bigint pasajero_id FK
    date desde
    date hasta
    bigint creado_por FK
    datetime baja_en
    datetime creado_en
  }
  parada_pasajero {
    bigint id PK
    bigint parada_id FK
    bigint pasajero_id FK
    bigint domicilio_id FK
  }
  recorrido ||--o{ recorrido : "pareja_id"
  recorrido ||--o{ recorrido_destino : "recorrido_id"
  recorrido ||--o{ parada : "recorrido_id"
  recorrido ||--o{ asignacion : "recorrido_id"
  parada ||--o{ parada_pasajero : "parada_id"
```

#### recorrido

Un sentido de un recorrido, con sus días y horario (RN-30).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| empresa_id | BIGINT | → empresa |
| nombre | VARCHAR(120) |  |
| sentido | ENUM | IDA, VUELTA |
| dias_semana | TINYINT | Máscara de bits, lunes = 1 |
| hora_salida | TIME |  |
| vehiculo_id | BIGINT | → vehiculo, nulo |
| conductor_id | BIGINT | → usuario, nulo (RN-09) |
| pareja_id | BIGINT | → recorrido. La vuelta de una ida y al revés (R-05) |
| estado | ENUM | BORRADOR, ACTIVO, INACTIVO (R-04, R-17) |
| paso_asistente | TINYINT | Último paso del borrador |
| creado_en | DATETIME | Fecha de alta |

#### recorrido_destino

Destinos del recorrido, en orden (R-12).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| recorrido_id | BIGINT | → recorrido |
| destino_id | BIGINT | → destino |
| orden | SMALLINT |  |
| hora_entrada | TIME |  |
| hora_salida | TIME |  |

**Índices:** Único (recorrido_id, destino_id).

#### parada

Parada del recorrido, en orden (R-01, R-02, R-16).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| recorrido_id | BIGINT | → recorrido |
| orden | SMALLINT |  |
| nombre | VARCHAR(80) |  |
| direccion | VARCHAR(255) |  |
| lat | DECIMAL(9,6) |  |
| lng | DECIMAL(9,6) |  |
| minutos_desde_salida | SMALLINT | Para la hora estimada (R-06) |
| manual | BOOLEAN | Parada a mano (R-16) |
| activa | BOOLEAN |  |
| creado_en | DATETIME | Fecha de alta |

#### asignacion

Pasajero en un recorrido, con fechas opcionales (R-08).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| recorrido_id | BIGINT | → recorrido |
| pasajero_id | BIGINT | → pasajero |
| desde | DATE | Nulo: desde hoy |
| hasta | DATE | Nulo: sin fin |
| creado_por | BIGINT | → usuario |
| baja_en | DATETIME |  |
| creado_en | DATETIME | Fecha de alta |

**Índices:** (recorrido_id, pasajero_id).

#### parada_pasajero

En qué parada sube o baja un pasajero según el domicilio (R-02).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| parada_id | BIGINT | → parada |
| pasajero_id | BIGINT | → pasajero |
| domicilio_id | BIGINT | → domicilio |

**Índices:** Único (parada_id, pasajero_id, domicilio_id).

### 5. Viajes

```mermaid
erDiagram
  viaje {
    bigint id PK
    bigint empresa_id FK
    bigint recorrido_id FK
    date fecha
    enum sentido
    enum estado
    bigint en_curso_recorrido_id
    bigint conductor_id FK
    bigint vehiculo_id FK
    char id_cliente
    datetime iniciado_en
    datetime terminado_en
    varchar motivo_cancelacion
  }
  viaje_parada {
    bigint id PK
    bigint viaje_id FK
    smallint orden
    enum tipo
    bigint parada_id FK
    bigint destino_id FK
    varchar nombre
    decimal lat
    decimal lng
    time hora_estimada
    datetime llegada_en
    datetime salida_en
  }
  viaje_pasajero {
    bigint id PK
    bigint viaje_id FK
    bigint pasajero_id FK
    bigint parada_casa_id FK
    bigint parada_destino_id FK
    enum estado
    datetime llegando_avisado_en
    datetime actualizado_en
  }
  marca {
    bigint id PK
    bigint viaje_pasajero_id FK
    enum estado
    char id_cliente
    datetime tomada_en
    datetime recibida_en
    bigint usuario_id FK
    bigint corrige_marca_id FK
  }
  ubicacion {
    bigint id PK
    bigint viaje_id FK
    decimal lat
    decimal lng
    smallint precision_m
    decimal velocidad
    smallint rumbo
    datetime tomada_en
    datetime recibida_en
  }
  viaje ||--o{ viaje_parada : "viaje_id"
  viaje ||--o{ viaje_pasajero : "viaje_id"
  viaje_parada ||--o{ viaje_pasajero : "parada_casa_id"
  viaje_parada ||--o{ viaje_pasajero : "parada_destino_id"
  viaje_pasajero ||--o{ marca : "viaje_pasajero_id"
  marca ||--o{ marca : "corrige_marca_id"
  viaje ||--o{ ubicacion : "viaje_id"
```

#### viaje

Una realización de un recorrido en una fecha (V-02).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| empresa_id | BIGINT | → empresa |
| recorrido_id | BIGINT | → recorrido |
| fecha | DATE | En la zona horaria de la empresa |
| sentido | ENUM | IDA, VUELTA |
| estado | ENUM | EN_CURSO, TERMINADO, CANCELADO, CERRADO_AUTOMATICO |
| en_curso_recorrido_id | BIGINT | Igual a recorrido_id mientras está en curso, nulo después. Único: garantiza un solo viaje en curso (V-03) |
| conductor_id | BIGINT | → usuario. Se conserva aunque se dé de baja (RN-73) |
| vehiculo_id | BIGINT | → vehiculo |
| id_cliente | CHAR(36) | Único. Evita duplicados al reintentar sin señal |
| iniciado_en | DATETIME |  |
| terminado_en | DATETIME |  |
| motivo_cancelacion | VARCHAR(255) |  |

**Índices:** Único (en_curso_recorrido_id); (empresa_id, fecha).

#### viaje_parada

Foto de las paradas y destinos del día al iniciar (RN-41).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| viaje_id | BIGINT | → viaje |
| orden | SMALLINT |  |
| tipo | ENUM | DOMICILIO, DESTINO |
| parada_id | BIGINT | → parada, nulo |
| destino_id | BIGINT | → destino, nulo |
| nombre | VARCHAR(120) |  |
| lat | DECIMAL(9,6) |  |
| lng | DECIMAL(9,6) |  |
| hora_estimada | TIME |  |
| llegada_en | DATETIME | "Llegué a [destino]" (V-08) |
| salida_en | DATETIME | "Salí de [destino]" (V-18) |

#### viaje_pasajero

Cada pasajero en el viaje y su estado actual.

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| viaje_id | BIGINT | → viaje |
| pasajero_id | BIGINT | → pasajero |
| parada_casa_id | BIGINT | → viaje_parada. Donde sube (ida) o baja (vuelta) |
| parada_destino_id | BIGINT | → viaje_parada. Su destino |
| estado | ENUM | PENDIENTE, SUBIO, NO_ESTA, BAJO, NO_VIAJA |
| llegando_avisado_en | DATETIME | N-02 sale una sola vez (RN-51) |
| actualizado_en | DATETIME |  |

**Índices:** Único (viaje_id, pasajero_id).

#### marca

Historial de marcas del conductor, incluidas las correcciones (V-05, V-06).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| viaje_pasajero_id | BIGINT | → viaje_pasajero |
| estado | ENUM | SUBIO, NO_ESTA, BAJO |
| id_cliente | CHAR(36) | Único (V-07, V-13) |
| tomada_en | DATETIME | Cuándo terminó la barra en el celular |
| recibida_en | DATETIME | Cuándo llegó al servidor |
| usuario_id | BIGINT | → usuario |
| corrige_marca_id | BIGINT | → marca. Nulo si no es corrección |

#### ubicacion

Puntos del GPS durante el viaje (V-12).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| viaje_id | BIGINT | → viaje |
| lat | DECIMAL(9,6) |  |
| lng | DECIMAL(9,6) |  |
| precision_m | SMALLINT |  |
| velocidad | DECIMAL(5,2) | km/h |
| rumbo | SMALLINT | Grados |
| tomada_en | DATETIME |  |
| recibida_en | DATETIME |  |

**Índices:** Único (viaje_id, tomada_en).

### 6. Avisos y mensajes

```mermaid
erDiagram
  aviso {
    bigint id PK
    bigint usuario_id FK
    bigint empresa_id FK
    enum tipo
    bigint pasajero_id FK
    bigint viaje_id FK
    bigint mensaje_id FK
    varchar titulo
    varchar cuerpo
    json datos
    datetime leido_en
    datetime retirado_en
    datetime creado_en
  }
  envio_push {
    bigint id PK
    bigint aviso_id FK
    bigint dispositivo_id FK
    enum estado
    varchar error
    datetime creado_en
  }
  preferencia_aviso {
    bigint usuario_id PK
    enum tipo PK
    boolean activo
  }
  mensaje {
    bigint id PK
    bigint empresa_id FK
    bigint autor_id FK
    enum alcance
    bigint recorrido_id FK
    bigint destino_id FK
    bigint pasajero_id FK
    bigint respuesta_a_id FK
    text texto
    datetime creado_en
  }
  mensaje_destinatario {
    bigint mensaje_id PK
    bigint usuario_id PK
    datetime leido_en
  }
  mensaje_rapido {
    bigint id PK
    bigint empresa_id FK
    varchar texto
    smallint orden
    boolean activo
  }
  mensaje ||--o{ aviso : "mensaje_id"
  aviso ||--o{ envio_push : "aviso_id"
  mensaje ||--o{ mensaje : "respuesta_a_id"
  mensaje ||--o{ mensaje_destinatario : "mensaje_id"
```

#### aviso

Aviso automático o de un mensaje, en la bandeja de una persona (N-09).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| usuario_id | BIGINT | → usuario |
| empresa_id | BIGINT | → empresa |
| tipo | ENUM | SALIO, LLEGANDO, SUBIO, NO_ESTA, BAJO, LLEGO_DESTINO, SALIO_DESTINO, DEMORADO, AUSENCIA, CORRECCION, DOMICILIO, CUOTA, MEMBRESIA, MENSAJE, OTRO |
| pasajero_id | BIGINT | → pasajero, nulo |
| viaje_id | BIGINT | → viaje, nulo |
| mensaje_id | BIGINT | → mensaje, nulo |
| titulo | VARCHAR(120) |  |
| cuerpo | VARCHAR(500) |  |
| datos | JSON | Para abrir la pantalla correcta |
| leido_en | DATETIME |  |
| retirado_en | DATETIME | Retirado por una corrección (N-16) |
| creado_en | DATETIME | Fecha de alta |

**Índices:** (usuario_id, creado_en).

#### envio_push

Cada intento de push de un aviso (N-14).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| aviso_id | BIGINT | → aviso |
| dispositivo_id | BIGINT | → dispositivo |
| estado | ENUM | ENVIADO, ACEPTADO, FALLIDO |
| error | VARCHAR(255) |  |
| creado_en | DATETIME | Fecha de alta |

#### preferencia_aviso

Tipos de aviso apagados por cada persona (F-13).

| Campo | Tipo | Nota |
|---|---|---|
| usuario_id | BIGINT | PK, → usuario |
| tipo | ENUM | PK. Mismos tipos que aviso |
| activo | BOOLEAN |  |

#### mensaje

Mensaje escrito por una persona (N-10, N-11, N-17, F-18).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| empresa_id | BIGINT | → empresa |
| autor_id | BIGINT | → usuario |
| alcance | ENUM | TODAS, RECORRIDO, DESTINO, FAMILIA, EMPRESA (de la familia a la empresa) |
| recorrido_id | BIGINT | → recorrido, nulo |
| destino_id | BIGINT | → destino, nulo |
| pasajero_id | BIGINT | → pasajero, nulo |
| respuesta_a_id | BIGINT | → mensaje. Nulo si no es respuesta (N-13) |
| texto | TEXT |  |
| creado_en | DATETIME | Fecha de alta |

#### mensaje_destinatario

A quién le llegó un mensaje y si lo leyó (N-19).

| Campo | Tipo | Nota |
|---|---|---|
| mensaje_id | BIGINT | PK, → mensaje |
| usuario_id | BIGINT | PK, → usuario |
| leido_en | DATETIME |  |

#### mensaje_rapido

Frases listas para el viaje (N-12, V-19).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| empresa_id | BIGINT | → empresa. Nulo: frase general del sistema |
| texto | VARCHAR(200) |  |
| orden | SMALLINT |  |
| activo | BOOLEAN |  |

### 7. Mensualidades

```mermaid
erDiagram
  configuracion_cuotas {
    bigint empresa_id PK
    tinyint dia_vencimiento
    tinyint dias_aviso_previo
    boolean recordar_dia_vencimiento
    tinyint repetir_cada_dias
    time hora_recordatorio
    varchar texto_recordatorio
    enum permiso_conductor
  }
  cuota_pago {
    bigint id PK
    bigint familia_id FK
    char mes
    date pagado_en
    varchar nota
    bigint registrado_por FK
    datetime deshecho_en
    datetime creado_en
  }
```

#### configuracion_cuotas

Configuración del módulo de cada empresa (C-01, C-06, C-07, C-12).

| Campo | Tipo | Nota |
|---|---|---|
| empresa_id | BIGINT | PK, → empresa |
| dia_vencimiento | TINYINT | Por defecto de la empresa |
| dias_aviso_previo | TINYINT |  |
| recordar_dia_vencimiento | BOOLEAN |  |
| repetir_cada_dias | TINYINT | Mientras siga vencida |
| hora_recordatorio | TIME |  |
| texto_recordatorio | VARCHAR(500) |  |
| permiso_conductor | ENUM | NADA, VER, VER_Y_REGISTRAR |

#### cuota_pago

Un mes de una familia marcado como pagado (C-04).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| familia_id | BIGINT | → familia |
| mes | CHAR(7) | AAAA-MM |
| pagado_en | DATE |  |
| nota | VARCHAR(255) |  |
| registrado_por | BIGINT | → usuario |
| deshecho_en | DATETIME | Deshacer |
| creado_en | DATETIME | Fecha de alta |

**Índices:** (familia_id, mes).

### 8. Membresía y sistema

```mermaid
erDiagram
  franja {
    bigint id PK
    int desde_pasajeros
    int hasta_pasajeros
    decimal precio_usd
    date vigente_desde
    date vigente_hasta
  }
  membresia_mes {
    bigint id PK
    bigint empresa_id FK
    char mes
    bigint franja_id FK
    int pasajeros_max
    decimal monto_usd
    date vence_el
    enum estado
  }
  membresia_pago {
    bigint id PK
    bigint membresia_mes_id FK
    enum medio
    varchar referencia
    date pagado_en
    bigint registrado_por FK
    datetime creado_en
  }
  parametro {
    varchar clave PK
    varchar valor
    varchar valor_defecto
    varchar descripcion
    bigint actualizado_por FK
    datetime actualizado_en
  }
  registro_cambio {
    bigint id PK
    bigint empresa_id FK
    bigint usuario_id FK
    varchar entidad
    bigint entidad_id
    varchar accion
    json antes
    json despues
    datetime creado_en
  }
  franja ||--o{ membresia_mes : "franja_id"
  membresia_mes ||--o{ membresia_pago : "membresia_mes_id"
```

#### franja

Precio por cantidad de pasajeros activos (P-05, RN-11).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| desde_pasajeros | INT |  |
| hasta_pasajeros | INT | Nulo: sin tope |
| precio_usd | DECIMAL(10,2) |  |
| vigente_desde | DATE |  |
| vigente_hasta | DATE | Nulo: vigente |

#### membresia_mes

Un mes de membresía de una empresa (P-06, P-07).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| empresa_id | BIGINT | → empresa |
| mes | CHAR(7) | AAAA-MM |
| franja_id | BIGINT | → franja. La más alta del mes (RN-10) |
| pasajeros_max | INT |  |
| monto_usd | DECIMAL(10,2) |  |
| vence_el | DATE | Día de pago del mes siguiente (RN-13) |
| estado | ENUM | EN_CURSO, NO_PAGADO, PAGADO |

**Índices:** Único (empresa_id, mes).

#### membresia_pago

Registro del pago de un mes (P-18, RN-12).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| membresia_mes_id | BIGINT | → membresia_mes |
| medio | ENUM | MANUAL (EN_LINEA más adelante, X-05) |
| referencia | VARCHAR(120) |  |
| pagado_en | DATE |  |
| registrado_por | BIGINT | → usuario |
| creado_en | DATETIME | Fecha de alta |

#### parametro

Parámetros configurables sin sacar versión (P-09).

| Campo | Tipo | Nota |
|---|---|---|
| clave | VARCHAR(60) | PK |
| valor | VARCHAR(255) |  |
| valor_defecto | VARCHAR(255) |  |
| descripcion | VARCHAR(255) |  |
| actualizado_por | BIGINT | → usuario |
| actualizado_en | DATETIME |  |

#### registro_cambio

Bajas y cambios importantes con fecha y usuario (E-09, RN-71).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| empresa_id | BIGINT | → empresa, nulo |
| usuario_id | BIGINT | → usuario |
| entidad | VARCHAR(40) | Ej. pasajero, marca, cuota_pago |
| entidad_id | BIGINT |  |
| accion | VARCHAR(30) | ALTA, CAMBIO, BAJA, CORRECCION, PAGO, DESHACER |
| antes | JSON |  |
| despues | JSON |  |
| creado_en | DATETIME | Fecha de alta |

**Índices:** (empresa_id, creado_en); (entidad, entidad_id).
## Qué se borra a los 90 días

Según RN-70, el borrado automático (parámetro de retención) alcanza solo a estas tablas: `viaje`, `viaje_parada`, `viaje_pasajero`, `marca`, `ubicacion`, `aviso` y `envio_push`. Todo lo demás, incluidos los mensajes, no se borra por antigüedad. También se limpian solas las tablas técnicas: `sesion` y `token_recuperacion` vencidos e `intento_ingreso` de más de un día.

## Control: tablas por módulo

| Módulo | Tablas |
|---|---|
| V · Viaje | viaje, viaje_parada, viaje_pasajero, marca, ubicacion |
| F · Familias | familia, familiar, domicilio, plan_semanal, domicilio_por_fecha, ausencia, consentimiento |
| N · Avisos | aviso, envio_push, preferencia_aviso, dispositivo, mensaje, mensaje_destinatario, mensaje_rapido |
| R · Recorridos | recorrido, recorrido_destino, parada, asignacion, parada_pasajero, destino |
| E · Empresa | empresa, vinculo_empresa, invitacion, vehiculo, pasajero, domicilio_cambio, registro_cambio |
| C · Mensualidades | configuracion_cuotas, cuota_pago, familia |
| P · Plataforma | franja, membresia_mes, membresia_pago, parametro, terminos_version |
| A · Cuentas | usuario, sesion, dispositivo, token_recuperacion, intento_ingreso |
| H · Historial | viaje, ubicacion, marca, ausencia (consultas) |
