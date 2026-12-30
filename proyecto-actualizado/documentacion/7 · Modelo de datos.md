# 7 · Modelo de datos

8 de diciembre de 2026 · Documento técnico. Sale de los documentos 1 a 6 y todavía no está programado.

## Para qué sirve

Define todas las tablas de la base de datos de la versión 1, sus campos y cómo se relacionan, antes de escribir código. Cada tabla cita entre paréntesis las funcionalidades (documento 3) y las reglas (documento 5) que la necesitan. Al final hay una tabla de control con la tabla que corresponde a cada módulo.

## Nombres técnicos (D-43)

Por la decisión D-43, todo lo técnico va en inglés: tablas, campos, valores de los enums, rutas, campos del JSON, eventos de Socket.IO, servicios y tareas. Lo que ve el usuario (pantallas, avisos, mensajes de error) sigue en español. Este glosario es el que se usa en este documento, en el 8 y en el código.

### Palabras del dominio

| Español | Inglés |
|---|---|
| pasajero | passenger |
| familia | family |
| familiar (responsable o autorizado) | family member |
| responsable | guardian |
| autorizado | authorized |
| empresa | company |
| conductor | driver |
| vehículo | vehicle |
| recorrido | route |
| parada | stop |
| destino | destination |
| domicilio | address |
| viaje | trip |
| ida / vuelta | outbound / return |
| marca (subió, no está, bajó) | mark |
| ubicación | location |
| ausencia | absence |
| aviso | notification |
| mensaje | message |
| mensaje rápido | quick message |
| mensualidad / cuota | fee |
| membresía | membership |
| franja | price tier |
| seguimiento | tracking |
| registro de cambios | change log |
| parámetro | parameter |
| términos | terms |
| sesión | session |
| dispositivo | device |
| invitación | invitation |

### Tablas

| Español | Inglés |
|---|---|
| usuario | `user` |
| sesion | `session` |
| dispositivo | `device` |
| token_recuperacion | `password_reset_token` |
| intento_ingreso | `login_attempt` |
| terminos_version | `terms_version` |
| consentimiento | `consent` |
| empresa | `company` |
| vinculo_empresa | `company_member` |
| invitacion | `invitation` |
| vehiculo | `vehicle` |
| destino | `destination` |
| familia | `family` |
| pasajero | `passenger` |
| familiar | `family_member` |
| domicilio | `address` |
| domicilio_cambio | `address_change` |
| plan_semanal | `weekly_plan` |
| domicilio_por_fecha | `address_by_date` |
| ausencia | `absence` |
| recorrido | `route` |
| recorrido_destino | `route_destination` |
| parada | `stop` |
| asignacion | `route_assignment` |
| parada_pasajero | `stop_passenger` |
| viaje | `trip` |
| viaje_parada | `trip_stop` |
| viaje_pasajero | `trip_passenger` |
| marca | `mark` |
| ubicacion | `location` |
| aviso | `notification` |
| envio_push | `push_delivery` |
| preferencia_aviso | `notification_preference` |
| mensaje | `message` |
| mensaje_destinatario | `message_recipient` |
| mensaje_rapido | `quick_message` |
| configuracion_cuotas | `fee_settings` |
| cuota_pago | `fee_payment` |
| franja | `price_tier` |
| membresia_periodo | `membership_period` |
| membresia_pago | `membership_payment` |
| parametro | `parameter` |
| registro_cambio | `change_log` |

Los campos y los valores de los enums ya figuran en inglés en cada tabla. Reglas para nombrar los que se agreguen:

- Fecha con hora: termina en `_at` (`created_at`, `deleted_at`). Fecha sin hora: termina en `_on` (`paid_on`, `due_on`) o es `date`, `start_date`, `end_date`.
- Booleanos en forma de afirmación: `active`, `is_system_admin`, `fees_enabled`.
- Valores de enums en mayúscula con guion bajo: `IN_PROGRESS`, `NO_SHOW`.
- En el JSON de la API, los mismos nombres en `camelCase` (`created_at` → `createdAt`).

Los diagramas de las versiones en Word todavía muestran los nombres en español: se regeneran aparte. Los de este archivo (Mermaid) ya están en inglés.

## Convenciones

- **Base:** MySQL 8, con Prisma como hoy (D-14, API propia).
- **Nombres:** tablas y campos en inglés (D-43), en singular y en minúscula con guion bajo (`trip_passenger`). Las fechas con hora terminan en `_at`; las fechas sin hora terminan en `_on` o son `date`, `start_date`, `end_date`. El glosario está en [Nombres técnicos (D-43)](#nombres-técnicos-d-43).
- **Claves:** cada tabla tiene `id` autoincremental, salvo las que se identifican por otra clave (por ejemplo, `parameter` por `key`). Las claves foráneas terminan en `_id`.
- **Empresa:** toda tabla con datos de una empresa tiene `company_id`, directo o a través de su tabla madre. Así se cumple el aislamiento entre empresas (RN-08).
- **Bajas lógicas:** nada de lo dado de alta se borra. Se marca con `active`, `status` o `deactivated_at` (RN-71).
- **Fechas y horas:** se guardan en UTC. "Hoy", los horarios y los vencimientos se calculan con la zona horaria de la empresa (RNF-19).
- **Sin señal:** lo que manda el celular del conductor (inicio de viaje, marcas, ubicaciones) lleva un `client_id` único, para que un reintento no duplique nada (V-07, V-13).

## Diagrama general

Muestra todas las tablas, con su clave y sus claves foráneas, agrupadas por área. Para que se pueda leer, no dibuja las relaciones con `user` ni con `company`, que llegan a casi todas las tablas, ni las de auditoría (`created_by`, `recorded_by`, etc.). Esas se ven en el diagrama de cada área y en las tablas de campos.

```mermaid
erDiagram
  user {
    bigint id PK
    bigint active_company_id FK
  }
  session {
    bigint id PK
    bigint user_id FK
    bigint device_id FK
  }
  device {
    bigint id PK
    bigint user_id FK
  }
  password_reset_token {
    bigint id PK
    bigint user_id FK
  }
  login_attempt {
    bigint id PK
  }
  terms_version {
    bigint id PK
  }
  consent {
    bigint id PK
    bigint user_id FK
    bigint terms_version_id FK
  }
  company {
    bigint id PK
  }
  company_member {
    bigint id PK
    bigint user_id FK
    bigint company_id FK
  }
  invitation {
    bigint id PK
    bigint company_id FK
    bigint passenger_id FK
  }
  vehicle {
    bigint id PK
    bigint company_id FK
    bigint regular_driver_id FK
  }
  destination {
    bigint id PK
    bigint company_id FK
  }
  family {
    bigint id PK
    bigint company_id FK
  }
  passenger {
    bigint id PK
    bigint company_id FK
    bigint family_id FK
    bigint destination_id FK
  }
  family_member {
    bigint id PK
    bigint user_id FK
    bigint passenger_id FK
  }
  address {
    bigint id PK
    bigint family_id FK
  }
  address_change {
    bigint id PK
    bigint address_id FK
  }
  weekly_plan {
    bigint id PK
    bigint passenger_id FK
    bigint address_id FK
    bigint destination_id FK
  }
  address_by_date {
    bigint id PK
    bigint passenger_id FK
    bigint address_id FK
  }
  absence {
    bigint id PK
    bigint passenger_id FK
  }
  route {
    bigint id PK
    bigint company_id FK
    bigint vehicle_id FK
    bigint driver_id FK
    bigint paired_route_id FK
  }
  route_destination {
    bigint id PK
    bigint route_id FK
    bigint destination_id FK
  }
  stop {
    bigint id PK
    bigint route_id FK
  }
  route_assignment {
    bigint id PK
    bigint route_id FK
    bigint passenger_id FK
  }
  stop_passenger {
    bigint id PK
    bigint stop_id FK
    bigint passenger_id FK
    bigint address_id FK
  }
  trip {
    bigint id PK
    bigint company_id FK
    bigint route_id FK
    bigint driver_id FK
    bigint vehicle_id FK
  }
  trip_stop {
    bigint id PK
    bigint trip_id FK
    bigint stop_id FK
    bigint destination_id FK
  }
  trip_passenger {
    bigint id PK
    bigint trip_id FK
    bigint passenger_id FK
    bigint home_stop_id FK
    bigint destination_stop_id FK
  }
  mark {
    bigint id PK
    bigint trip_passenger_id FK
    bigint user_id FK
    bigint corrects_mark_id FK
  }
  location {
    bigint id PK
    bigint trip_id FK
  }
  notification {
    bigint id PK
    bigint user_id FK
    bigint company_id FK
    bigint passenger_id FK
    bigint trip_id FK
    bigint message_id FK
  }
  push_delivery {
    bigint id PK
    bigint notification_id FK
    bigint device_id FK
  }
  notification_preference {
    bigint user_id PK
    enum type PK
  }
  message {
    bigint id PK
    bigint company_id FK
    bigint author_id FK
    bigint route_id FK
    bigint destination_id FK
    bigint passenger_id FK
    bigint reply_to_id FK
  }
  message_recipient {
    bigint message_id PK
    bigint user_id PK
  }
  quick_message {
    bigint id PK
    bigint company_id FK
  }
  fee_settings {
    bigint company_id PK
  }
  fee_payment {
    bigint id PK
    bigint family_id FK
  }
  price_tier {
    bigint id PK
  }
  membership_period {
    bigint id PK
    bigint company_id FK
    bigint price_tier_id FK
  }
  membership_payment {
    bigint id PK
    bigint membership_period_id FK
  }
  parameter {
    varchar key PK
  }
  change_log {
    bigint id PK
    bigint company_id FK
    bigint user_id FK
    bigint passenger_id FK
  }
  device ||--o{ session : "device_id"
  terms_version ||--o{ consent : "terms_version_id"
  passenger ||--o{ invitation : "passenger_id"
  family ||--o{ passenger : "family_id"
  destination ||--o{ passenger : "destination_id"
  passenger ||--o{ family_member : "passenger_id"
  family ||--o{ address : "family_id"
  address ||--o{ address_change : "address_id"
  passenger ||--o{ weekly_plan : "passenger_id"
  address ||--o{ weekly_plan : "address_id"
  destination ||--o{ weekly_plan : "destination_id"
  passenger ||--o{ address_by_date : "passenger_id"
  address ||--o{ address_by_date : "address_id"
  passenger ||--o{ absence : "passenger_id"
  vehicle ||--o{ route : "vehicle_id"
  route ||--o{ route : "paired_route_id"
  route ||--o{ route_destination : "route_id"
  destination ||--o{ route_destination : "destination_id"
  route ||--o{ stop : "route_id"
  route ||--o{ route_assignment : "route_id"
  passenger ||--o{ route_assignment : "passenger_id"
  stop ||--o{ stop_passenger : "stop_id"
  passenger ||--o{ stop_passenger : "passenger_id"
  address ||--o{ stop_passenger : "address_id"
  route ||--o{ trip : "route_id"
  vehicle ||--o{ trip : "vehicle_id"
  trip ||--o{ trip_stop : "trip_id"
  stop ||--o{ trip_stop : "stop_id"
  destination ||--o{ trip_stop : "destination_id"
  trip ||--o{ trip_passenger : "trip_id"
  passenger ||--o{ trip_passenger : "passenger_id"
  trip_stop ||--o{ trip_passenger : "home_stop_id"
  trip_stop ||--o{ trip_passenger : "destination_stop_id"
  trip_passenger ||--o{ mark : "trip_passenger_id"
  mark ||--o{ mark : "corrects_mark_id"
  trip ||--o{ location : "trip_id"
  passenger ||--o{ notification : "passenger_id"
  trip ||--o{ notification : "trip_id"
  message ||--o{ notification : "message_id"
  notification ||--o{ push_delivery : "notification_id"
  device ||--o{ push_delivery : "device_id"
  route ||--o{ message : "route_id"
  destination ||--o{ message : "destination_id"
  passenger ||--o{ message : "passenger_id"
  message ||--o{ message : "reply_to_id"
  message ||--o{ message_recipient : "message_id"
  family ||--o{ fee_payment : "family_id"
  price_tier ||--o{ membership_period : "price_tier_id"
  membership_period ||--o{ membership_payment : "membership_period_id"
```

En los diagramas, PK marca la clave primaria, FK una clave foránea, y cada línea une "uno" (la barra) con "muchos" (la pata de gallo). GitHub los dibuja solos.

## Conceptos nuevos que aparecen en el modelo

- **Familia:** agrupa a los hermanos. Comparten domicilios, responsables y cuota (C-02, F-16). No es una pantalla nueva: se crea sola cuando la empresa da de alta un pasajero con un responsable nuevo, y se reutiliza cuando el responsable ya tiene otro hijo en la empresa.
- **Foto del viaje:** al iniciar, el viaje copia sus paradas y pasajeros en `trip_stop` y `trip_passenger` (RN-41). Por eso un cambio del recorrido no afecta un viaje en curso, y el historial queda fiel.
- **Marca:** cada toque del conductor que se ejecuta queda en `mark`, incluidas las correcciones. El estado actual del pasajero queda en `trip_passenger.status`.
- **Un solo viaje en curso por recorrido:** lo garantiza la base con el campo `in_progress_route_id`, que es único y solo tiene valor mientras el viaje está en curso (V-03).

## Tablas por área
### 1. Cuentas y acceso

```mermaid
erDiagram
  user {
    bigint id PK
    varchar email
    varchar password_hash
    varchar first_name
    varchar last_name
    varchar phone
    varchar google_sub
    varchar apple_sub
    boolean is_system_admin
    bigint active_company_id FK
    smallint arriving_notice_minutes
    enum status
    datetime deleted_at
    varchar deleted_email
    datetime created_at
  }
  session {
    bigint id PK
    bigint user_id FK
    char token_family
    char token_hash
    datetime expires_at
    datetime revoked_at
    bigint device_id FK
    datetime created_at
  }
  device {
    bigint id PK
    bigint user_id FK
    varchar push_token
    enum platform
    datetime last_used_at
    datetime created_at
  }
  password_reset_token {
    bigint id PK
    bigint user_id FK
    char token_hash
    datetime expires_at
    datetime used_at
    datetime created_at
  }
  login_attempt {
    bigint id PK
    varchar email
    varchar ip
    boolean succeeded
    datetime created_at
  }
  terms_version {
    bigint id PK
    enum type
    varchar version
    varchar url
    datetime published_at
    bigint published_by FK
  }
  consent {
    bigint id PK
    bigint user_id FK
    bigint terms_version_id FK
    datetime accepted_at
  }
  user ||--o{ session : "user_id"
  device ||--o{ session : "device_id"
  user ||--o{ device : "user_id"
  user ||--o{ password_reset_token : "user_id"
  user ||--o{ consent : "user_id"
  terms_version ||--o{ consent : "terms_version_id"
```

#### user

Una persona, con una sola cuenta por email (RN-74).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| email | VARCHAR(190) | Único. Nulo solo en una cuenta borrada: al borrarla (RN-07) el email pasa a deleted_email y queda libre para una cuenta nueva |
| password_hash | VARCHAR(255) | Nulo si solo entra con Google o Apple |
| first_name | VARCHAR(80) |  |
| last_name | VARCHAR(80) |  |
| phone | VARCHAR(30) | Obligatorio (decidido el 16/12) |
| google_sub | VARCHAR(64) | Único, nulo. Se vacía al borrar la cuenta (RN-07) |
| apple_sub | VARCHAR(64) | Único, nulo. Se vacía al borrar la cuenta (RN-07) |
| is_system_admin | BOOLEAN | Administrador del sistema |
| active_company_id | BIGINT | → company. Última empresa elegida (A-04) |
| arriving_notice_minutes | SMALLINT | 5 por defecto (F-13) |
| status | ENUM | ACTIVE, DELETED (borrado lógico, RN-07) |
| deleted_at | DATETIME |  |
| deleted_email | VARCHAR(190) | Email que tenía la cuenta borrada (RN-07) |
| created_at | DATETIME | Fecha de alta |

#### session

Sesión con renovación y detección de robo (A-06).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| user_id | BIGINT | → user |
| token_family | CHAR(36) | Agrupa las renovaciones de una misma sesión |
| token_hash | CHAR(64) | Único. Hash del token de renovación |
| expires_at | DATETIME |  |
| revoked_at | DATETIME |  |
| device_id | BIGINT | → device, nulo |
| created_at | DATETIME | Fecha de alta |

#### device

Celular o navegador con su token de push (A-12).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| user_id | BIGINT | → user |
| push_token | VARCHAR(255) | Único |
| platform | ENUM | ANDROID, IOS, WEB |
| last_used_at | DATETIME |  |
| created_at | DATETIME | Fecha de alta |

#### password_reset_token

Link de recuperar contraseña: un uso, 1 hora (A-08).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| user_id | BIGINT | → user |
| token_hash | CHAR(64) | Único |
| expires_at | DATETIME |  |
| used_at | DATETIME |  |
| created_at | DATETIME | Fecha de alta |

#### login_attempt

Para el bloqueo por intentos (A-07).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| email | VARCHAR(190) |  |
| ip | VARCHAR(45) |  |
| succeeded | BOOLEAN |  |
| created_at | DATETIME | Fecha de alta |

**Índices:** (email, created_at); (ip, created_at).

#### terms_version

Versiones publicadas de términos, privacidad y consentimiento (P-19).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| type | ENUM | TERMS, PRIVACY, CONSENT |
| version | VARCHAR(20) |  |
| url | VARCHAR(255) | Texto publicado |
| published_at | DATETIME |  |
| published_by | BIGINT | → user |

#### consent

Quién aceptó qué versión y cuándo (F-02, RN-72).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| user_id | BIGINT | → user |
| terms_version_id | BIGINT | → terms_version |
| accepted_at | DATETIME |  |

**Índices:** Único (user_id, terms_version_id).

### 2. Empresa

```mermaid
erDiagram
  company {
    bigint id PK
    varchar name
    char country
    varchar time_zone
    varchar tax_id
    varchar contact_name
    varchar contact_phone
    varchar contact_email
    enum status
    date trial_ends_on
    tinyint billing_day
    datetime suspended_at
    boolean fees_enabled
    datetime created_at
  }
  company_member {
    bigint id PK
    bigint user_id FK
    bigint company_id FK
    enum role
    enum status
    datetime deactivated_at
    datetime created_at
  }
  invitation {
    bigint id PK
    bigint company_id FK
    enum role
    bigint passenger_id FK
    varchar name
    varchar mobile_phone
    varchar email
    char token_hash
    bigint invited_by FK
    datetime expires_at
    datetime used_at
    bigint used_by FK
    datetime canceled_at
    datetime created_at
  }
  vehicle {
    bigint id PK
    bigint company_id FK
    varchar license_plate
    smallint seats
    bigint regular_driver_id FK
    boolean active
    datetime created_at
  }
  destination {
    bigint id PK
    bigint company_id FK
    varchar name
    varchar address_line
    decimal lat
    decimal lng
    boolean active
    datetime created_at
  }
  company ||--o{ company_member : "company_id"
  company ||--o{ invitation : "company_id"
  company ||--o{ vehicle : "company_id"
  company ||--o{ destination : "company_id"
```

#### company

La cuenta de una empresa de transporte (o conductor independiente).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| name | VARCHAR(120) |  |
| country | CHAR(2) | Código ISO |
| time_zone | VARCHAR(50) | Ej. America/Montevideo (RNF-19) |
| tax_id | VARCHAR(30) | Única por país, nula |
| contact_name | VARCHAR(120) | Obligatorio (16/12) |
| contact_phone | VARCHAR(30) | Obligatorio (16/12) |
| contact_email | VARCHAR(190) | Obligatorio (16/12) |
| status | ENUM | TRIAL, ACTIVE, SUSPENDED, INACTIVE (P-02) |
| trial_ends_on | DATE | Fin del período de prueba, que es gratis (P-14): el primer día sin prueba, en la zona horaria de la empresa (fecha de alta más los días de prueba). Ese día la empresa pasa a activa y su primer período de membresía empieza el primer día de vencimiento desde esta fecha (ese mismo día, si es de vencimiento) (D-42, 16/12; 17/12) |
| billing_day | TINYINT | Día del mes en que vence la membresía. Sale del día de alta y se puede cambiar (D-42) |
| suspended_at | DATETIME |  |
| suspension_reason | ENUM | MANUAL, NONPAYMENT. Por qué está suspendida: a mano (P-02) o por falta de pago (P-16); solo la de falta de pago se reactiva sola al pagar (P-18, D-56, 30/12). Null si no está suspendida |
| fees_enabled | BOOLEAN | Módulo de mensualidades, apagado por defecto (C-01) |
| created_at | DATETIME | Fecha de alta |

**Índices:** Único (country, tax_id).

#### company_member

Rol de un usuario en una empresa: administrador o conductor (A-02).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| user_id | BIGINT | → user |
| company_id | BIGINT | → company |
| role | ENUM | ADMIN, DRIVER |
| status | ENUM | ACTIVE, INACTIVE |
| deactivated_at | DATETIME |  |
| created_at | DATETIME | Fecha de alta |

**Índices:** Único (user_id, company_id, role).

#### invitation

Link de invitación de un uso, 7 días (A-01, RN-02).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| company_id | BIGINT | → company |
| role | ENUM | ADMIN, DRIVER, GUARDIAN, AUTHORIZED |
| passenger_id | BIGINT | → passenger. Nulo: solo GUARDIAN y AUTHORIZED lo llevan |
| name | VARCHAR(120) | A quién se invita |
| mobile_phone | VARCHAR(30) |  |
| email | VARCHAR(190) | Nulo |
| token_hash | CHAR(64) | Único |
| invited_by | BIGINT | → user |
| expires_at | DATETIME |  |
| used_at | DATETIME | Nulo hasta que se acepta |
| used_by | BIGINT | → user. Nulo hasta que se acepta |
| canceled_at | DATETIME | Nulo si no se canceló |
| created_at | DATETIME | Fecha de alta |

#### vehicle

Vehículo de la empresa (E-03).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| company_id | BIGINT | → company |
| license_plate | VARCHAR(20) | Única en la empresa |
| seats | SMALLINT | Capacidad (R-10) |
| regular_driver_id | BIGINT | → user, nulo |
| active | BOOLEAN | Se desactiva, no se borra (RN-33) |
| created_at | DATETIME | Fecha de alta |

#### destination

Escuela o club, elegido en el mapa (R-14).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| company_id | BIGINT | → company |
| name | VARCHAR(120) |  |
| address_line | VARCHAR(255) |  |
| lat | DECIMAL(9,6) |  |
| lng | DECIMAL(9,6) |  |
| active | BOOLEAN | RN-33 |
| created_at | DATETIME | Fecha de alta |

### 3. Pasajeros y familias

```mermaid
erDiagram
  family {
    bigint id PK
    bigint company_id FK
    varchar name
    tinyint fee_due_day
    datetime created_at
  }
  passenger {
    bigint id PK
    bigint company_id FK
    bigint family_id FK
    varchar first_name
    varchar last_name
    varchar document_number
    enum status
    bigint destination_id FK
    boolean rides_outbound
    boolean rides_return
    datetime activated_at
    datetime deactivated_at
    datetime created_at
  }
  family_member {
    bigint id PK
    bigint user_id FK
    bigint passenger_id FK
    enum type
    bigint invited_by FK
    datetime deactivated_at
    datetime created_at
  }
  address {
    bigint id PK
    bigint family_id FK
    varchar short_name
    varchar address_line
    decimal lat
    decimal lng
    enum status
    bigint resolved_by FK
    datetime resolved_at
    boolean active
    bigint created_by FK
    datetime created_at
  }
  address_change {
    bigint id PK
    bigint address_id FK
    varchar address_line
    decimal lat
    decimal lng
    bigint requested_by FK
    enum status
    bigint resolved_by FK
    datetime resolved_at
    datetime created_at
  }
  weekly_plan {
    bigint id PK
    bigint passenger_id FK
    tinyint weekday
    enum direction
    bigint address_id FK
    bigint destination_id FK
  }
  address_by_date {
    bigint id PK
    bigint passenger_id FK
    date date
    enum direction
    bigint address_id FK
    bigint created_by FK
    datetime canceled_at
    datetime created_at
  }
  absence {
    bigint id PK
    bigint passenger_id FK
    date start_date
    date end_date
    enum direction
    enum source
    bigint created_by FK
    datetime canceled_at
    datetime created_at
  }
  family ||--o{ passenger : "family_id"
  passenger ||--o{ family_member : "passenger_id"
  family ||--o{ address : "family_id"
  address ||--o{ address_change : "address_id"
  passenger ||--o{ weekly_plan : "passenger_id"
  address ||--o{ weekly_plan : "address_id"
  passenger ||--o{ address_by_date : "passenger_id"
  address ||--o{ address_by_date : "address_id"
  passenger ||--o{ absence : "passenger_id"
```

#### family

Agrupa a los hermanos: comparten domicilios, responsables y cuota (C-02).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| company_id | BIGINT | → company |
| name | VARCHAR(120) | Ej. "Familia Pérez" |
| fee_due_day | TINYINT | Nulo: usa el de la empresa (C-02) |
| created_at | DATETIME | Fecha de alta |

#### passenger

Quien viaja (E-04).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| company_id | BIGINT | → company |
| family_id | BIGINT | → family |
| first_name | VARCHAR(80) |  |
| last_name | VARCHAR(80) |  |
| document_number | VARCHAR(30) | Nulo hasta que lo carga la familia. Único en la empresa (RN-20) |
| status | ENUM | WAITING_FOR_FAMILY, READY, INACTIVE (E-12) |
| destination_id | BIGINT | → destination. Destino por defecto |
| rides_outbound | BOOLEAN |  |
| rides_return | BOOLEAN |  |
| activated_at | DATETIME | Cuenta para la franja (RN-10) |
| deactivated_at | DATETIME | RN-14 |
| created_at | DATETIME | Fecha de alta |

**Índices:** Único (company_id, document_number).

#### family_member

Responsable o autorizado de un pasajero (F-14, E-07).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| user_id | BIGINT | → user |
| passenger_id | BIGINT | → passenger |
| type | ENUM | GUARDIAN, AUTHORIZED |
| invited_by | BIGINT | → user |
| deactivated_at | DATETIME | Quitar un autorizado |
| created_at | DATETIME | Fecha de alta |

**Índices:** Único (user_id, passenger_id).

#### address

Domicilio de la familia, con nombre corto (E-05).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| family_id | BIGINT | → family |
| short_name | VARCHAR(40) | Ej. "Casa de mamá" |
| address_line | VARCHAR(255) |  |
| lat | DECIMAL(9,6) |  |
| lng | DECIMAL(9,6) |  |
| status | ENUM | PENDING, ACCEPTED, REJECTED. Uno nuevo de un pasajero ya asignado queda PENDING hasta que la empresa lo acepta (RN-23, E-14) |
| resolved_by | BIGINT | → user, nulo |
| resolved_at | DATETIME |  |
| active | BOOLEAN |  |
| created_by | BIGINT | → user |
| created_at | DATETIME | Fecha de alta |

#### address_change

Domicilio nuevo o cambiado por una familia con un pasajero ya asignado, esperando que la empresa lo acepte (E-14, RN-23). Si es nuevo, el domicilio queda PENDING; si es un cambio, el domicilio sigue con la dirección anterior (18/12).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| address_id | BIGINT | → address |
| address_line | VARCHAR(255) | Nueva |
| lat | DECIMAL(9,6) |  |
| lng | DECIMAL(9,6) |  |
| requested_by | BIGINT | → user |
| status | ENUM | PENDING, ACCEPTED, REJECTED |
| resolved_by | BIGINT | → user, nulo. Nulo hasta que se acepta o se rechaza (18/12) |
| resolved_at | DATETIME |  |
| created_at | DATETIME | Fecha de alta |

#### weekly_plan

Por día y sentido, domicilio y destino (R-09, RN-24).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| passenger_id | BIGINT | → passenger |
| weekday | TINYINT | 1 (lunes) a 7 |
| direction | ENUM | OUTBOUND, RETURN |
| address_id | BIGINT | → address |
| destination_id | BIGINT | → destination |

**Índices:** Único (passenger_id, weekday, direction).

#### address_by_date

"Mañana va a lo de la abuela" (F-19, RN-27).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| passenger_id | BIGINT | → passenger |
| date | DATE |  |
| direction | ENUM | OUTBOUND, RETURN |
| address_id | BIGINT | → address |
| created_by | BIGINT | → user |
| canceled_at | DATETIME |  |
| created_at | DATETIME | Fecha de alta |

**Índices:** (passenger_id, date).

#### absence

No viaja hoy, mañana o un rango (F-11, R-11, RN-46).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| passenger_id | BIGINT | → passenger |
| start_date | DATE |  |
| end_date | DATE |  |
| direction | ENUM | OUTBOUND, RETURN, BOTH |
| source | ENUM | FAMILY, COMPANY |
| created_by | BIGINT | → user |
| canceled_at | DATETIME |  |
| created_at | DATETIME | Fecha de alta |

**Índices:** (passenger_id, start_date, end_date).

### 4. Recorridos

```mermaid
erDiagram
  route {
    bigint id PK
    bigint company_id FK
    varchar name
    enum direction
    tinyint weekdays
    time departure_time
    bigint vehicle_id FK
    bigint driver_id FK
    bigint paired_route_id FK
    enum status
    tinyint wizard_step
    datetime created_at
  }
  route_destination {
    bigint id PK
    bigint route_id FK
    bigint destination_id FK
    smallint sort_order
    time entry_time
    time departure_time
    smallint minutes_from_departure
  }
  stop {
    bigint id PK
    bigint route_id FK
    smallint sort_order
    varchar name
    varchar address_line
    decimal lat
    decimal lng
    smallint minutes_from_departure
    boolean manual
    boolean active
    datetime created_at
  }
  route_assignment {
    bigint id PK
    bigint route_id FK
    bigint passenger_id FK
    date start_date
    date end_date
    bigint created_by FK
    datetime deactivated_at
    datetime created_at
  }
  stop_passenger {
    bigint id PK
    bigint stop_id FK
    bigint passenger_id FK
    bigint address_id FK
  }
  route ||--o{ route : "paired_route_id"
  route ||--o{ route_destination : "route_id"
  route ||--o{ stop : "route_id"
  route ||--o{ route_assignment : "route_id"
  stop ||--o{ stop_passenger : "stop_id"
```

#### route

Un sentido de un recorrido, con sus días y horario (RN-30).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| company_id | BIGINT | → company |
| name | VARCHAR(120) |  |
| direction | ENUM | OUTBOUND, RETURN |
| weekdays | TINYINT | Máscara de bits, lunes = 1 |
| departure_time | TIME |  |
| vehicle_id | BIGINT | → vehicle, nulo |
| driver_id | BIGINT | → user, nulo (RN-09) |
| paired_route_id | BIGINT | → route. La vuelta de una ida y al revés (R-05) |
| status | ENUM | DRAFT, ACTIVE, INACTIVE (R-04, R-17) |
| wizard_step | TINYINT | Último paso del borrador |
| created_at | DATETIME | Fecha de alta |

#### route_destination

Destinos del recorrido, en orden (R-12).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| route_id | BIGINT | → route |
| destination_id | BIGINT | → destination |
| sort_order | SMALLINT |  |
| entry_time | TIME |  |
| departure_time | TIME |  |
| minutes_from_departure | SMALLINT | Para la hora estimada (R-06) |

**Índices:** Único (route_id, destination_id).

#### stop

Parada del recorrido, en orden (R-01, R-02, R-16).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| route_id | BIGINT | → route |
| sort_order | SMALLINT |  |
| name | VARCHAR(80) |  |
| address_line | VARCHAR(255) |  |
| lat | DECIMAL(9,6) |  |
| lng | DECIMAL(9,6) |  |
| minutes_from_departure | SMALLINT | Para la hora estimada (R-06) |
| manual | BOOLEAN | Parada a mano (R-16) |
| active | BOOLEAN |  |
| created_at | DATETIME | Fecha de alta |

#### route_assignment

Pasajero en un recorrido, con fechas opcionales (R-08).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| route_id | BIGINT | → route |
| passenger_id | BIGINT | → passenger |
| start_date | DATE | Nulo: desde hoy |
| end_date | DATE | Nulo: sin fin |
| created_by | BIGINT | → user |
| deactivated_at | DATETIME |  |
| created_at | DATETIME | Fecha de alta |

**Índices:** (route_id, passenger_id).

#### stop_passenger

En qué parada sube o baja un pasajero según el domicilio (R-02).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| stop_id | BIGINT | → stop |
| passenger_id | BIGINT | → passenger |
| address_id | BIGINT | → address |

**Índices:** Único (stop_id, passenger_id, address_id).

### 5. Viajes

```mermaid
erDiagram
  trip {
    bigint id PK
    bigint company_id FK
    bigint route_id FK
    date date
    enum direction
    enum status
    bigint in_progress_route_id
    bigint driver_id FK
    bigint vehicle_id FK
    char client_id
    datetime started_at
    datetime finished_at
    varchar cancellation_reason
  }
  trip_stop {
    bigint id PK
    bigint trip_id FK
    smallint sort_order
    enum type
    bigint stop_id FK
    bigint destination_id FK
    varchar name
    varchar address_line
    decimal lat
    decimal lng
    time estimated_time
    datetime arrived_at
    datetime departed_at
  }
  trip_passenger {
    bigint id PK
    bigint trip_id FK
    bigint passenger_id FK
    bigint home_stop_id FK
    bigint destination_stop_id FK
    enum status
    datetime arriving_notified_at
    datetime updated_at
  }
  mark {
    bigint id PK
    bigint trip_passenger_id FK
    enum status
    char client_id
    datetime captured_at
    datetime received_at
    bigint user_id FK
    bigint corrects_mark_id FK
  }
  location {
    bigint id PK
    bigint trip_id FK
    decimal lat
    decimal lng
    smallint accuracy_m
    decimal speed
    smallint heading
    datetime captured_at
    datetime received_at
  }
  trip ||--o{ trip_stop : "trip_id"
  trip ||--o{ trip_passenger : "trip_id"
  trip_stop ||--o{ trip_passenger : "home_stop_id"
  trip_stop ||--o{ trip_passenger : "destination_stop_id"
  trip_passenger ||--o{ mark : "trip_passenger_id"
  mark ||--o{ mark : "corrects_mark_id"
  trip ||--o{ location : "trip_id"
```

#### trip

Una realización de un recorrido en una fecha (V-02).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| company_id | BIGINT | → company |
| route_id | BIGINT | → route |
| date | DATE | En la zona horaria de la empresa |
| direction | ENUM | OUTBOUND, RETURN |
| status | ENUM | IN_PROGRESS, FINISHED, CANCELED, AUTO_CLOSED |
| in_progress_route_id | BIGINT | Igual a route_id mientras está en curso, nulo después. Único: garantiza un solo viaje en curso (V-03) |
| driver_id | BIGINT | → user. Se conserva aunque se dé de baja (RN-73) |
| vehicle_id | BIGINT | → vehicle |
| client_id | CHAR(36) | Único. Evita duplicados al reintentar sin señal |
| started_at | DATETIME |  |
| finished_at | DATETIME |  |
| cancellation_reason | VARCHAR(255) |  |

**Índices:** Único (in_progress_route_id); (company_id, date).

#### trip_stop

Foto de las paradas y destinos del día al iniciar (RN-41).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| trip_id | BIGINT | → trip |
| sort_order | SMALLINT |  |
| type | ENUM | ADDRESS, DESTINATION |
| stop_id | BIGINT | → stop, nulo |
| destination_id | BIGINT | → destination, nulo |
| name | VARCHAR(120) |  |
| address_line | VARCHAR(255) | La dirección, para mostrarla al conductor (V-04, 21/12) |
| lat | DECIMAL(9,6) |  |
| lng | DECIMAL(9,6) |  |
| estimated_time | TIME |  |
| arrived_at | DATETIME | "Llegué a [destino]" (V-08) |
| departed_at | DATETIME | "Salí de [destino]" (V-18) |

#### trip_passenger

Cada pasajero en el viaje y su estado actual.

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| trip_id | BIGINT | → trip |
| passenger_id | BIGINT | → passenger |
| home_stop_id | BIGINT | → trip_stop. Donde sube (ida) o baja (vuelta) |
| destination_stop_id | BIGINT | → trip_stop. Su destino |
| status | ENUM | PENDING, BOARDED, NO_SHOW, DROPPED_OFF, NOT_RIDING |
| arriving_notified_at | DATETIME | Cuándo salió el primer «llegando» de este pasajero. A cada persona le sale una vez, a sus minutos (N-02, RN-51) |
| updated_at | DATETIME |  |

**Índices:** Único (trip_id, passenger_id).

#### mark

Historial de marcas del conductor, incluidas las correcciones (V-05, V-06).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| trip_passenger_id | BIGINT | → trip_passenger |
| status | ENUM | BOARDED, NO_SHOW, DROPPED_OFF |
| client_id | CHAR(36) | Único (V-07, V-13) |
| captured_at | DATETIME | Cuándo terminó la barra en el celular |
| received_at | DATETIME | Cuándo llegó al servidor |
| user_id | BIGINT | → user |
| corrects_mark_id | BIGINT | → mark. Nulo si no es corrección |

#### location

Puntos del GPS durante el viaje (V-12).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| trip_id | BIGINT | → trip |
| lat | DECIMAL(9,6) |  |
| lng | DECIMAL(9,6) |  |
| accuracy_m | SMALLINT |  |
| speed | DECIMAL(5,2) | km/h |
| heading | SMALLINT | Grados |
| captured_at | DATETIME |  |
| received_at | DATETIME |  |

**Índices:** Único (trip_id, captured_at).

### 6. Avisos y mensajes

```mermaid
erDiagram
  notification {
    bigint id PK
    bigint user_id FK
    bigint company_id FK
    enum type
    bigint passenger_id FK
    bigint trip_id FK
    bigint message_id FK
    varchar title
    varchar body
    json data
    datetime read_at
    datetime withdrawn_at
    datetime created_at
  }
  push_delivery {
    bigint id PK
    bigint notification_id FK
    bigint device_id FK
    enum status
    varchar error
    datetime created_at
  }
  notification_preference {
    bigint user_id PK
    enum type PK
    boolean active
  }
  message {
    bigint id PK
    bigint company_id FK
    bigint author_id FK
    enum scope
    bigint route_id FK
    bigint destination_id FK
    bigint passenger_id FK
    bigint reply_to_id FK
    text text
    datetime created_at
  }
  message_recipient {
    bigint message_id PK
    bigint user_id PK
    datetime read_at
  }
  quick_message {
    bigint id PK
    bigint company_id FK
    varchar text
    smallint sort_order
    boolean active
  }
  message ||--o{ notification : "message_id"
  notification ||--o{ push_delivery : "notification_id"
  message ||--o{ message : "reply_to_id"
  message ||--o{ message_recipient : "message_id"
```

#### notification

Aviso automático o de un mensaje, en la bandeja de una persona (N-09).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| user_id | BIGINT | → user |
| company_id | BIGINT | → company |
| type | ENUM | DEPARTED, ARRIVING, BOARDED, NO_SHOW, DROPPED_OFF, ARRIVED_AT_DESTINATION, LEFT_DESTINATION, DELAYED, ABSENCE, CORRECTION, ADDRESS, FEE, MEMBERSHIP, MESSAGE, OTHER |
| passenger_id | BIGINT | → passenger, nulo |
| trip_id | BIGINT | → trip, nulo |
| message_id | BIGINT | → message, nulo |
| title | VARCHAR(120) |  |
| body | VARCHAR(500) |  |
| data | JSON | Para abrir la pantalla correcta |
| read_at | DATETIME |  |
| withdrawn_at | DATETIME | Retirado por una corrección (N-16) |
| created_at | DATETIME | Fecha de alta |

**Índices:** (user_id, created_at).

#### push_delivery

Cada intento de push de un aviso (N-14).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| notification_id | BIGINT | → notification |
| device_id | BIGINT | → device |
| status | ENUM | SENT, ACCEPTED, FAILED |
| error | VARCHAR(255) |  |
| created_at | DATETIME | Fecha de alta |

#### notification_preference

Tipos de aviso apagados por cada persona (F-13).

| Campo | Tipo | Nota |
|---|---|---|
| user_id | BIGINT | PK, → user |
| type | ENUM | PK. Mismos tipos que aviso |
| active | BOOLEAN |  |

#### message

Mensaje escrito por una persona (N-10, N-11, N-17, F-18).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| company_id | BIGINT | → company |
| author_id | BIGINT | → user |
| scope | ENUM | ALL, ROUTE, DESTINATION, FAMILY, COMPANY (de la familia a la empresa) |
| route_id | BIGINT | → route, nulo |
| destination_id | BIGINT | → destination, nulo |
| passenger_id | BIGINT | → passenger, nulo |
| reply_to_id | BIGINT | → message. Nulo si no es respuesta (N-13) |
| text | TEXT |  |
| created_at | DATETIME | Fecha de alta |

#### message_recipient

A quién le llegó un mensaje y si lo leyó (N-19).

| Campo | Tipo | Nota |
|---|---|---|
| message_id | BIGINT | PK, → message |
| user_id | BIGINT | PK, → user |
| read_at | DATETIME |  |

#### quick_message

Frases listas para el viaje (N-12, V-19).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| company_id | BIGINT | → company. Nulo: frase general del sistema |
| text | VARCHAR(200) |  |
| sort_order | SMALLINT |  |
| active | BOOLEAN |  |

### 7. Mensualidades

```mermaid
erDiagram
  fee_settings {
    bigint company_id PK
    tinyint due_day
    tinyint reminder_days_before
    boolean remind_on_due_day
    tinyint repeat_every_days
    time reminder_time
    varchar reminder_text
    enum driver_permission
    date enabled_on
  }
  fee_payment {
    bigint id PK
    bigint family_id FK
    char month
    date paid_on
    varchar note
    bigint recorded_by FK
    datetime undone_at
    datetime created_at
  }
```

#### fee_settings

Configuración del módulo de cada empresa (C-01, C-06, C-07, C-12).

| Campo | Tipo | Nota |
|---|---|---|
| company_id | BIGINT | PK, → company |
| due_day | TINYINT | Por defecto de la empresa |
| reminder_days_before | TINYINT |  |
| remind_on_due_day | BOOLEAN |  |
| repeat_every_days | TINYINT | Mientras siga vencida |
| reminder_time | TIME |  |
| reminder_text | VARCHAR(500) |  |
| driver_permission | ENUM | NONE, VIEW, VIEW_AND_RECORD |
| enabled_on | DATE | El día de la empresa en que se prendió el módulo por primera vez; antes no se debe nada (D-51) |

#### fee_payment

Un mes de una familia marcado como pagado (C-04).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| family_id | BIGINT | → family |
| month | CHAR(7) | AAAA-MM |
| paid_on | DATE |  |
| note | VARCHAR(255) |  |
| recorded_by | BIGINT | → user |
| undone_at | DATETIME | Deshacer |
| created_at | DATETIME | Fecha de alta |

**Índices:** (family_id, month).

### 8. Membresía y sistema

```mermaid
erDiagram
  price_tier {
    bigint id PK
    int min_passengers
    int max_passengers
    decimal price_usd
    date valid_from
    date valid_to
  }
  membership_period {
    bigint id PK
    bigint company_id FK
    date starts_on
    date ends_on
    bigint price_tier_id FK
    int peak_passengers
    decimal amount_usd
    date due_on
    enum status
  }
  membership_payment {
    bigint id PK
    bigint membership_period_id FK
    enum method
    varchar reference
    date paid_on
    bigint recorded_by FK
    datetime created_at
  }
  parameter {
    varchar key PK
    varchar value
    varchar default_value
    varchar description
    bigint updated_by FK
    datetime updated_at
  }
  change_log {
    bigint id PK
    bigint company_id FK
    bigint user_id FK
    varchar entity
    bigint entity_id
    bigint passenger_id FK
    varchar action
    json before
    json after
    datetime created_at
  }
  price_tier ||--o{ membership_period : "price_tier_id"
  membership_period ||--o{ membership_payment : "membership_period_id"
```

#### price_tier

Precio por cantidad de pasajeros activos (P-05, RN-11).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| min_passengers | INT |  |
| max_passengers | INT | Nulo: sin tope |
| price_usd | DECIMAL(10,2) |  |
| valid_from | DATE |  |
| valid_to | DATE | Nulo: vigente |

#### membership_period

Un período de membresía de una empresa, de un vencimiento al siguiente. Se paga por adelantado: el pago vence el primer día del período. La prueba es gratis: el primer período empieza el primer día de vencimiento después de terminar la prueba (D-42, decidido el 16/12; P-06, P-07, P-14).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| company_id | BIGINT | → company |
| starts_on | DATE | Primer día del período: el día de vencimiento de la empresa, company.billing_day (D-42) |
| ends_on | DATE | Último día del período: el día anterior al próximo vencimiento (D-42) |
| price_tier_id | BIGINT | → price_tier. La más alta del período (RN-10). Si no llega a ninguna (por ejemplo, sin pasajeros), la más baja vigente (17/12) |
| peak_passengers | INT |  |
| amount_usd | DECIMAL(10,2) |  |
| due_on | DATE | Vencimiento del pago: el primer día del período, porque se paga por adelantado (D-42, 16/12). Los días de gracia se cuentan desde acá (RN-13) |
| status | ENUM | IN_PROGRESS, UNPAID, PAID. Al terminar sin pagar pasa a UNPAID (P-06) |

**Índices:** Único (company_id, starts_on).

Una empresa suspendida o de baja no suma períodos: al volver a activa, el siguiente arranca en su próximo vencimiento (D-57, decidido el 30/12). Un período pagado no cambia de franja: si sube, la nueva va desde el período siguiente (D-57).

#### membership_payment

Registro del pago de un período (P-18, RN-12).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| membership_period_id | BIGINT | → membership_period |
| method | ENUM | MANUAL, ONLINE. ONLINE queda previsto para el cobro en línea (X-05); en la versión 1 se usa MANUAL |
| reference | VARCHAR(120) |  |
| paid_on | DATE |  |
| recorded_by | BIGINT | → user |
| created_at | DATETIME | Fecha de alta |

#### parameter

Parámetros configurables sin sacar versión (P-09).

| Campo | Tipo | Nota |
|---|---|---|
| key | VARCHAR(60) | PK |
| value | VARCHAR(255) |  |
| default_value | VARCHAR(255) |  |
| description | VARCHAR(255) | Obligatorio (16/12) |
| updated_by | BIGINT | → user |
| updated_at | DATETIME |  |

#### change_log

Bajas y cambios importantes con fecha y usuario (E-09, RN-71).

| Campo | Tipo | Nota |
|---|---|---|
| id | BIGINT | PK, autoincremental |
| company_id | BIGINT | → company, nulo |
| user_id | BIGINT | → user, nulo. Nulo: lo hizo el sistema solo, en una tarea programada (por ejemplo, el fin de la prueba); la API lo muestra como «Sistema» (17/12) |
| entity | VARCHAR(40) | Ej. passenger, mark, fee_payment |
| entity_id | BIGINT |  |
| passenger_id | BIGINT | → passenger, nulo. El pasajero al que se refiere el cambio, para ver su historial completo con el filtro por pasajero (E-09). Nulo si el cambio no toca a un pasajero (17/12) |
| action | VARCHAR(30) | CREATE, UPDATE, DEACTIVATE, CORRECTION, PAYMENT, UNDO, ENTER (el administrador del sistema entra a la empresa, P-12; 16/12) |
| before | JSON |  |
| after | JSON |  |
| created_at | DATETIME | Fecha de alta |

**Índices:** (company_id, created_at); (entity, entity_id); (company_id, passenger_id, created_at).
## Qué se borra a los 90 días

Según RN-70, el borrado automático (parámetro de retención) alcanza solo a estas tablas: `trip`, `trip_stop`, `trip_passenger`, `mark`, `location`, `notification` y `push_delivery`. Todo lo demás, incluidos los mensajes, no se borra por antigüedad. También se limpian solas las tablas técnicas: `session` y `password_reset_token` vencidos e `login_attempt` de más de un día.

## Control: tablas por módulo

| Módulo | Tablas |
|---|---|
| V · Viaje | trip, trip_stop, trip_passenger, mark, location |
| F · Familias | family, family_member, address, weekly_plan, address_by_date, absence, consent |
| N · Avisos | notification, push_delivery, notification_preference, device, message, message_recipient, quick_message |
| R · Recorridos | route, route_destination, stop, route_assignment, stop_passenger, destination |
| E · Empresa | company, company_member, invitation, vehicle, passenger, address_change, change_log |
| C · Mensualidades | fee_settings, fee_payment, family |
| P · Plataforma | price_tier, membership_period, membership_payment, parameter, terms_version |
| A · Cuentas | user, session, device, password_reset_token, login_attempt |
| H · Historial | trip, location, mark, absence (consultas) |
