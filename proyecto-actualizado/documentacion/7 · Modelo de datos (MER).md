# 7 · Modelo de datos (MER)

8 de diciembre de 2026 · Documento 7 del set. Sale de los documentos 1 a 6 y todavía no tiene código.

Este documento define cómo va a quedar la base de datos de MICROS: qué tablas hay, qué guarda cada una, cómo se relacionan y qué regla de negocio cuida cada restricción. El documento 8 (estructura de la API) usa estos mismos nombres.

## Cómo leerlo

- **Base:** MySQL 8 con Prisma, igual que hoy (D-14).
- **Nombres:** tablas y columnas en español y en `snake_case`. En Prisma, los modelos van en `PascalCase` y los campos en `camelCase`, mapeados con `@@map` y `@map`.
- **Ids:** `uuid` (`CHAR(36)`) en todas las tablas, salvo `ubicacion.id` y `viaje_evento.id`, que son `BIGINT` autoincremental porque tienen muchísimas filas.
- **Fechas y horas:** las fechas y horas exactas (`*_en`) se guardan en UTC (`DATETIME(3)`). Las fechas de calendario (`fecha`, `desde`, `hasta`) y las horas del día (`hora_*`) se guardan como fecha u hora local de la empresa (RNF-19).
- **Bajas:** toda baja es lógica (RN-71), con `activo` o con una fecha de baja. Solo se borran físicamente cuatro cosas: el histórico vencido (RN-70), una parada vacía que nunca se usó (RN-32), un borrador de recorrido y el token de push de un celular que cerró sesión.
- **Columnas comunes:** todas las tablas tienen `creado_en` y, si se pueden editar, `actualizado_en`. En los diagramas no se repiten.
- **Lo que se calcula no se guarda:** el estado del pasajero (E-12), el estado de una invitación (E-08), el estado de la cuota (C-03) y la ventana de seguimiento (RN-50) salen de otras columnas. Así nunca quedan desactualizados.

## Diagrama general

Solo las tablas y sus relaciones. El detalle de cada tabla está en las secciones siguientes.

```mermaid
erDiagram
    usuario ||--o{ vinculo_empresa : "tiene"
    empresa ||--o{ vinculo_empresa : "tiene"
    empresa ||--o{ invitacion : "manda"
    empresa ||--o{ familia : "tiene"
    familia ||--o{ familia_integrante : "la forman"
    usuario ||--o{ familia_integrante : "es"
    familia ||--o{ familia_pasajero : "incluye"
    pasajero ||--o{ familia_pasajero : "pertenece"
    empresa ||--o{ pasajero : "tiene"
    familia ||--o{ domicilio : "carga"
    pasajero ||--o{ plan_semanal : "tiene"
    domicilio ||--o{ plan_semanal : "se usa en"
    destino ||--o{ plan_semanal : "se usa en"
    pasajero ||--o{ ausencia : "tiene"
    pasajero ||--o{ cambio_domicilio_fecha : "tiene"
    empresa ||--o{ destino : "tiene"
    empresa ||--o{ vehiculo : "tiene"
    empresa ||--o{ recorrido : "tiene"
    recorrido ||--o{ parada : "tiene"
    parada ||--o{ parada_domicilio : "junta"
    domicilio ||--o{ parada_domicilio : "cae en"
    recorrido ||--o{ asignacion : "lleva"
    pasajero ||--o{ asignacion : "viaja en"
    recorrido ||--o{ viaje : "se hace en"
    viaje ||--o{ viaje_parada : "copia"
    viaje ||--o{ viaje_pasajero : "copia"
    viaje ||--o{ viaje_evento : "registra"
    viaje ||--o{ ubicacion : "graba"
    usuario ||--o{ aviso : "recibe"
    empresa ||--o{ mensaje : "tiene"
    mensaje ||--o{ mensaje_destinatario : "llega a"
    empresa ||--o| configuracion_cuotas : "configura"
    familia ||--o{ pago_cuota : "paga"
    empresa ||--o{ periodo_membresia : "debe"
    periodo_membresia ||--o{ pago_membresia : "se paga con"
    franja ||--o{ periodo_membresia : "precio de"
```

## 1. Cuentas y acceso

Módulos A y P-19. Un usuario es una persona con una sola cuenta por email (RN-74), sin importar en cuántas empresas esté ni con qué roles.

```mermaid
erDiagram
    usuario {
        uuid id PK
        varchar email UK "una cuenta por email (RN-74)"
        varchar nombre
        varchar apellido
        varchar telefono "celular, para Llamar (F-09)"
        varchar hash_contrasena "null si solo entra con Google o Apple"
        bool es_admin_sistema
        int version_token "se incrementa para cerrar todas las sesiones"
        int minutos_llegando "5 por defecto (F-13)"
        datetime borrado_en "borrado lógico (RN-07)"
    }
    identidad_externa {
        uuid id PK
        uuid usuario_id FK
        enum proveedor "google o apple"
        varchar sujeto "id de la persona en Google o Apple"
    }
    token_renovacion {
        uuid id PK
        uuid usuario_id FK
        char hash_token UK "sha256"
        datetime vence_en
        datetime rotado_en
        datetime revocado_en
        uuid reemplazado_por_id FK
    }
    recuperacion_contrasena {
        uuid id PK
        uuid usuario_id FK
        char hash_token UK
        datetime vence_en "1 hora (A-08)"
        datetime usado_en
    }
    dispositivo {
        uuid id PK
        uuid usuario_id FK
        enum plataforma "android, ios"
        varchar token_push UK
        datetime ultimo_uso_en
    }
    preferencia_aviso {
        uuid usuario_id PK, FK
        enum tipo_aviso PK
        bool activo
    }
    documento_legal {
        uuid id PK
        enum tipo "terminos, privacidad, consentimiento"
        varchar version
        text contenido
        datetime publicado_en
        uuid publicado_por FK
    }
    aceptacion_documento {
        uuid usuario_id PK, FK
        uuid documento_legal_id PK, FK
        datetime aceptado_en
    }
    usuario ||--o{ identidad_externa : "entra con"
    usuario ||--o{ token_renovacion : "tiene"
    usuario ||--o{ recuperacion_contrasena : "pide"
    usuario ||--o{ dispositivo : "usa"
    usuario ||--o{ preferencia_aviso : "elige"
    usuario ||--o{ aceptacion_documento : "acepta"
    documento_legal ||--o{ aceptacion_documento : "aceptado en"
```

| Tabla | Para qué | Reglas que cuida |
|---|---|---|
| `usuario` | La persona. No guarda roles de empresa: esos salen de `vinculo_empresa` y `familia_integrante`. | RN-07 (borrado lógico), RN-74 |
| `identidad_externa` | Ingreso con Google o Apple. Única por `(proveedor, sujeto)`. | A-17 |
| `token_renovacion` | Sesión con renovación y detección de robo, igual que hoy. | A-06, A-14 |
| `recuperacion_contrasena` | Link de un solo uso que vence en 1 hora. | A-08 |
| `dispositivo` | Token de push de cada celular. Se borra al cerrar sesión o si Google o Apple lo marcan inválido. | A-12, N-14 |
| `preferencia_aviso` | Tipos de aviso apagados. Si no hay fila, el aviso está prendido. | RN-53, F-13 |
| `documento_legal` | Versiones de términos, privacidad y consentimiento. Rige la última publicada de cada tipo. | P-19 |
| `aceptacion_documento` | Quién aceptó qué versión y cuándo. Si falta la aceptación de la versión vigente, se pide de nuevo. | RN-72, F-02 |

## 2. Empresa, equipo e invitaciones

Módulos P-01, P-02, E-01, E-02, E-08 y A-01 a A-04.

```mermaid
erDiagram
    empresa {
        uuid id PK
        varchar nombre
        varchar identificacion_fiscal "única por país (P-04)"
        char pais "ISO 3166-1, por ejemplo UY"
        varchar zona_horaria "IANA, por ejemplo America/Montevideo"
        varchar telefono
        varchar email_contacto
        enum estado "en_prueba, activa, suspendida, de_baja"
        date prueba_hasta "P-14"
        datetime estado_cambiado_en
    }
    vinculo_empresa {
        uuid id PK
        uuid usuario_id FK
        uuid empresa_id FK
        enum rol "administrador, conductor"
        bool activo
        datetime desactivado_en
    }
    invitacion {
        uuid id PK
        uuid empresa_id FK
        enum rol "administrador, conductor, responsable, autorizado"
        uuid familia_id FK "para responsable o autorizado"
        varchar nombre
        varchar telefono
        varchar email
        char hash_token UK
        datetime vence_en "7 días (RN-02)"
        datetime usada_en
        uuid usada_por FK
        datetime cancelada_en
        uuid creada_por FK
    }
    usuario ||--o{ vinculo_empresa : "tiene"
    empresa ||--o{ vinculo_empresa : "tiene"
    empresa ||--o{ invitacion : "manda"
    usuario ||--o{ invitacion : "crea o usa"
```

| Tabla | Para qué | Reglas que cuida |
|---|---|---|
| `empresa` | La cuenta que contrata la app. El estado manda sobre el acceso de todos sus usuarios. | RN-01, RN-05, P-02, RNF-19 |
| `vinculo_empresa` | El vínculo de un usuario con una empresa como **administrador** o **conductor**. Único por `(usuario_id, empresa_id, rol)`. Dar de baja a un conductor pone `activo = false` y no toca sus viajes. | RN-04, RN-09, A-02, A-03 |
| `invitacion` | Link de un solo uso. Su estado (pendiente, aceptada, vencida o cancelada) se calcula con `usada_en`, `cancelada_en` y `vence_en`. Reenviar cambia el token y la vigencia. | RN-02, RN-03, E-08 |

**Por qué los roles de familia no van en `vinculo_empresa`:** el responsable y el autorizado salen de `familia_integrante`, que ya dice de qué familia y de qué empresa son. Si se guardaran en los dos lados, se podrían contradecir. La lista de empresas de un usuario es la suma de sus vínculos activos y de sus familias activas.

## 3. Pasajeros, familias y domicilios

Módulos E-04 a E-07, E-12 a E-16, F-11, F-14 a F-19, R-08, R-09 y R-11.

```mermaid
erDiagram
    familia {
        uuid id PK
        uuid empresa_id FK
        varchar nombre "Familia Pérez"
        tinyint dia_vencimiento_cuota "null: el de la empresa (C-02)"
        bool activa
    }
    familia_integrante {
        uuid id PK
        uuid familia_id FK
        uuid usuario_id FK
        enum rol "responsable, autorizado"
        varchar parentesco "mamá, abuela, niñera"
        bool activo
        uuid invitado_por FK
        datetime quitado_en
    }
    pasajero {
        uuid id PK
        uuid empresa_id FK
        varchar nombre
        varchar apellido
        varchar documento "null hasta que lo carga la familia; único por empresa (RN-20)"
        uuid destino_habitual_id FK "el del alta (E-04)"
        enum viaja "ida_y_vuelta, solo_ida, solo_vuelta"
        datetime datos_completos_en "null: Esperando a la familia (E-12)"
        bool activo
        datetime baja_en
    }
    familia_pasajero {
        uuid familia_id PK, FK
        uuid pasajero_id PK, FK
    }
    domicilio {
        uuid id PK
        uuid familia_id FK
        varchar nombre "Casa de mamá"
        varchar direccion
        decimal lat
        decimal lng
        bool activo
    }
    solicitud_cambio_domicilio {
        uuid id PK
        uuid domicilio_id FK
        varchar direccion_nueva
        decimal lat_nueva
        decimal lng_nueva
        enum estado "pendiente, aceptada, reemplazada"
        uuid pedida_por FK
        uuid resuelta_por FK
        datetime resuelta_en
    }
    plan_semanal {
        uuid id PK
        uuid pasajero_id FK
        tinyint dia_semana "1 lunes a 7 domingo"
        enum sentido "ida, vuelta"
        uuid domicilio_id FK
        uuid destino_id FK
    }
    cambio_domicilio_fecha {
        uuid id PK
        uuid pasajero_id FK
        date fecha
        enum sentido "ida, vuelta"
        uuid domicilio_id FK
        uuid creado_por FK
        datetime cancelado_en
    }
    ausencia {
        uuid id PK
        uuid pasajero_id FK
        date desde
        date hasta
        enum sentido "ida, vuelta, ambos"
        enum origen "familia, empresa"
        varchar motivo
        uuid creada_por FK
        datetime cancelada_en
    }
    familia ||--o{ familia_integrante : "la forman"
    familia ||--o{ familia_pasajero : "incluye"
    pasajero ||--o{ familia_pasajero : "pertenece"
    familia ||--o{ domicilio : "carga"
    domicilio ||--o{ solicitud_cambio_domicilio : "pide cambiar"
    pasajero ||--o{ plan_semanal : "tiene"
    domicilio ||--o{ plan_semanal : "usado en"
    pasajero ||--o{ cambio_domicilio_fecha : "tiene"
    domicilio ||--o{ cambio_domicilio_fecha : "usado en"
    pasajero ||--o{ ausencia : "tiene"
```

| Tabla | Para qué | Reglas que cuida |
|---|---|---|
| `familia` | Responsables y autorizados de uno o más pasajeros de una empresa. Es la unidad de la cuota (D-05). | Glosario, C-02 |
| `familia_integrante` | Quién está en la familia y con qué rol. Un autorizado ve los viajes y avisos de los pasajeros de su familia, pero no cuotas ni domicilios (RN-25). Quitarlo pone `activo = false`. | RN-03, RN-25, F-14, F-15 |
| `pasajero` | Quien viaja. El estado **Esperando a la familia** o **Listo para asignar** se calcula: `datos_completos_en` se llena cuando la familia confirma el asistente (F-16) o la empresa carga los datos (E-13). | RN-20, RN-22, E-12, E-16 |
| `familia_pasajero` | Un pasajero puede estar en más de una familia (por ejemplo, padres separados) y una familia puede tener varios hermanos. | Glosario |
| `domicilio` | Es de la familia, no del pasajero: con varios hermanos se carga una vez (F-16). | RN-21, E-05 |
| `solicitud_cambio_domicilio` | Si la familia cambia un domicilio que ya usa una parada, el cambio queda pendiente y la parada no se mueve hasta que la empresa acepta. Si no hay pasajeros asignados, se aplica directo y no se crea solicitud. | RN-23, E-14 |
| `plan_semanal` | Una fila por pasajero, día y sentido, única por `(pasajero_id, dia_semana, sentido)`. Si no hay fila, ese día y sentido no viaja. "Igual todos los días" es cargar las mismas filas en los cinco días. | RN-24, R-09, R-13 |
| `cambio_domicilio_fecha` | Otro domicilio ya cargado para una fecha y sentido. Manda sobre el plan semanal. Hay como mucho uno vigente por `(pasajero_id, fecha, sentido)`. | RN-27, F-19 |
| `ausencia` | No viaja en un rango de fechas y sentido. La carga la familia (F-11) o la empresa (R-11). Cancelarla llena `cancelada_en`; acortarla cambia `hasta`. | RN-46, F-11, R-11 |

## 4. Destinos, vehículos y recorridos

Módulos R, E-03 y R-14.

```mermaid
erDiagram
    destino {
        uuid id PK
        uuid empresa_id FK
        varchar nombre "Escuela N° 1"
        enum tipo "escuela, club, otro"
        varchar direccion
        decimal lat
        decimal lng
        bool activo
    }
    vehiculo {
        uuid id PK
        uuid empresa_id FK
        varchar matricula "única por empresa"
        smallint lugares
        uuid conductor_habitual_id FK
        bool activo
    }
    recorrido {
        uuid id PK
        uuid empresa_id FK
        varchar nombre "Ida al colegio"
        enum sentido "ida, vuelta"
        uuid recorrido_pareja_id FK "la otra mitad: ida o vuelta (R-05)"
        varchar dias_semana "1,2,3,4,5"
        time hora_salida
        uuid vehiculo_id FK
        uuid conductor_id FK "null si quedó sin conductor (RN-09)"
        bool activo
    }
    parada {
        uuid id PK
        uuid recorrido_id FK
        smallint orden
        enum tipo "domicilio, destino"
        uuid destino_id FK "solo si tipo es destino"
        varchar nombre
        varchar direccion
        decimal lat
        decimal lng
        time hora_estimada "en un destino: entrada en la ida, salida en la vuelta (R-12)"
        bool hora_ajustada "la empresa la cambió a mano (R-06)"
        bool manual "creada en el mapa (R-16)"
        bool usada_en_viaje "si es true no se borra (RN-32)"
    }
    parada_domicilio {
        uuid parada_id PK, FK
        uuid domicilio_id PK, FK
        uuid recorrido_id FK "copiado, para que un domicilio caiga en una sola parada"
    }
    asignacion {
        uuid id PK
        uuid pasajero_id FK
        uuid recorrido_id FK
        date desde
        date hasta "null: sin fin (R-08)"
        datetime finalizada_en
    }
    borrador_recorrido {
        uuid id PK
        uuid empresa_id FK
        uuid usuario_id FK
        uuid recorrido_id FK "null si es uno nuevo"
        tinyint paso "1 a 5"
        json datos
    }
    empresa ||--o{ destino : "tiene"
    empresa ||--o{ vehiculo : "tiene"
    empresa ||--o{ recorrido : "tiene"
    vehiculo ||--o{ recorrido : "por defecto en"
    recorrido ||--o| recorrido : "pareja"
    recorrido ||--o{ parada : "tiene"
    destino ||--o{ parada : "es"
    parada ||--o{ parada_domicilio : "junta"
    recorrido ||--o{ asignacion : "lleva"
```

| Tabla | Para qué | Reglas que cuida |
|---|---|---|
| `destino` | Lugares de la empresa, sin catálogo general. Nunca se borran: se desactivan. | D-17, RN-33, R-14 |
| `vehiculo` | La camioneta, con su conductor habitual. Se desactiva, no se borra. | RN-33, E-03 |
| `recorrido` | Un trayecto en un sentido. La ida y la vuelta de un grupo se crean juntas y quedan unidas con `recorrido_pareja_id`, pero se editan por separado. Un recorrido no se borra: se desactiva. | RN-30, RN-32, R-05, R-17 |
| `parada` | Los puntos del recorrido, en orden. Los destinos también son paradas, así que el orden de casas y escuelas vive en una sola lista (R-01, R-12). | RN-30, RN-31, RN-32 |
| `parada_domicilio` | Qué domicilios caen en cada parada. Los domicilios a menos de 30 m comparten parada. Una parada a mano (R-16) junta los domicilios de los pasajeros que suben ahí. Un domicilio está en una sola parada por recorrido. | RN-31, R-02, R-16 |
| `asignacion` | El pasajero va en este recorrido entre `desde` y `hasta`. La parada del día **no** se guarda acá: sale del plan semanal (domicilio del día → `parada_domicilio`). | RN-22, R-08, R-15 |
| `borrador_recorrido` | El asistente se guarda solo en el servidor, así se puede seguir en otro dispositivo. Se borra al confirmar. | R-04, UX-10 |

**Cómo se arman las paradas del día (R-15):** para cada pasajero con asignación vigente en esa fecha se toma el domicilio del día (primero `cambio_domicilio_fecha`, si no, `plan_semanal`), se busca su parada con `parada_domicilio` y su destino con `plan_semanal.destino_id`. Las paradas sin pasajeros ese día no se incluyen. No se guarda nada: es un cálculo que usan la vista de un día y el inicio del viaje.

## 5. Viajes

Módulos V, F-04 a F-10 y H. Todo esto es **histórico**: se borra a los 90 días (RN-70).

```mermaid
erDiagram
    viaje {
        uuid id PK
        uuid empresa_id FK
        uuid recorrido_id FK
        date fecha "en la zona de la empresa"
        enum sentido
        enum estado "en_curso, terminado, cancelado"
        uuid conductor_id FK "quién lo hizo (RN-73)"
        uuid vehiculo_id FK
        varchar id_cliente UK "evita dos viajes por doble toque o sin señal (V-03)"
        datetime iniciado_en
        datetime terminado_en
        datetime cancelado_en
        varchar motivo_cancelacion
        uuid recorrido_en_curso UK "columna generada: recorrido_id si está en curso"
        decimal ultima_lat
        decimal ultima_lng
        datetime ultima_ubicacion_en
    }
    viaje_parada {
        uuid id PK
        uuid viaje_id FK
        uuid parada_id FK "puede quedar null"
        smallint orden
        enum tipo "domicilio, destino"
        uuid destino_id FK
        varchar nombre
        varchar direccion
        decimal lat
        decimal lng
        time hora_estimada
        datetime llegada_en "Llegué a destino (ida)"
        datetime salida_en "Salí de destino (vuelta)"
    }
    viaje_pasajero {
        uuid id PK
        uuid viaje_id FK
        uuid pasajero_id FK
        uuid viaje_parada_id FK "su domicilio del día"
        uuid viaje_parada_destino_id FK "su destino del día"
        enum estado "pendiente, subio, no_esta, bajo, no_viaja"
        datetime marcado_en
        datetime aviso_llegando_en "para avisar una sola vez (RN-51)"
    }
    viaje_evento {
        bigint id PK
        uuid viaje_id FK
        enum tipo "inicio, marca, llegue_destino, sali_destino, terminar, cancelar"
        uuid viaje_pasajero_id FK
        uuid viaje_parada_id FK
        enum estado_anterior
        enum estado_nuevo
        bool es_correccion
        varchar id_cliente UK "la misma acción desde la cola se registra una vez (V-07)"
        uuid usuario_id FK
        datetime ocurrido_en "hora del celular"
        datetime recibido_en "hora del servidor"
    }
    ubicacion {
        bigint id PK
        uuid viaje_id FK
        decimal lat
        decimal lng
        decimal velocidad
        decimal rumbo
        decimal precision
        datetime registrada_en "hora del celular"
        datetime recibida_en
    }
    viaje ||--o{ viaje_parada : "copia"
    viaje ||--o{ viaje_pasajero : "copia"
    viaje ||--o{ viaje_evento : "registra"
    viaje ||--o{ ubicacion : "graba"
    viaje_parada ||--o{ viaje_pasajero : "levanta o deja"
    viaje_pasajero ||--o{ viaje_evento : "marcado en"
```

| Tabla | Para qué | Reglas que cuida |
|---|---|---|
| `viaje` | Una vez concreta del recorrido. La columna generada `recorrido_en_curso` es única, así la base misma impide dos viajes en curso del mismo recorrido, aunque lleguen dos pedidos a la vez. Guarda la última posición para no leer `ubicacion` cada vez. | RN-40, RN-44, RN-45, RN-73, V-03 |
| `viaje_parada` | Copia de las paradas del día al iniciar. Si después la empresa cambia el recorrido, el viaje en curso no cambia (V-02). | RN-41, V-08, V-18 |
| `viaje_pasajero` | El estado actual de cada pasajero en el viaje, con su parada y su destino del día. | RN-41, RN-42, RN-47 |
| `viaje_evento` | Lo que hizo el conductor, en orden: cada marca, cada corrección, Llegué, Salí, Terminar y Cancelar. Con `id_cliente` único, lo que llega dos veces desde la cola sin señal se registra una vez. Es la base del historial y de la auditoría del viaje. | RN-42, V-06, V-07, V-13 |
| `ubicacion` | Los puntos del GPS, cada 5 segundos. Es la tabla más grande: va con índice por `(viaje_id, registrada_en)`. | V-12, H-01 |

**Al borrar el histórico (RN-70):** al borrar un viaje se borran en cascada sus paradas, pasajeros, eventos y ubicaciones. Los avisos se borran aparte, por su propia fecha.

## 6. Avisos y mensajes

Módulo N.

```mermaid
erDiagram
    aviso {
        uuid id PK
        uuid usuario_id FK "a quién"
        uuid empresa_id FK
        enum tipo
        varchar titulo
        varchar texto
        uuid viaje_id FK "null al borrar el viaje"
        uuid pasajero_id FK
        uuid mensaje_id FK
        json destino_app "pantalla que abre al tocarlo"
        datetime leido_en
        datetime retirado_en "corrección de una marca (V-06)"
        uuid reemplazado_por_id FK
    }
    envio_push {
        uuid id PK
        uuid aviso_id FK
        uuid dispositivo_id FK
        enum resultado "aceptado, rechazado, error"
        varchar detalle
        datetime enviado_en
    }
    mensaje {
        uuid id PK
        uuid empresa_id FK
        uuid autor_id FK
        enum alcance "recorrido, viaje, destino, familia, todas, empresa, respuesta"
        uuid recorrido_id FK
        uuid viaje_id FK
        uuid destino_id FK
        uuid familia_id FK
        uuid pasajero_id FK "de qué hijo habla (F-18)"
        uuid responde_a_id FK
        uuid mensaje_rapido_id FK
        text texto
    }
    mensaje_destinatario {
        uuid mensaje_id PK, FK
        uuid usuario_id PK, FK
        datetime leido_en
    }
    mensaje_rapido {
        uuid id PK
        uuid empresa_id FK "null: general del sistema"
        varchar texto
        smallint orden
        bool activo
    }
    aviso ||--o{ envio_push : "se manda por"
    mensaje ||--o{ mensaje_destinatario : "llega a"
    mensaje ||--o{ mensaje : "respuestas"
    mensaje_rapido ||--o{ mensaje : "usado en"
```

| Tabla | Para qué | Reglas que cuida |
|---|---|---|
| `aviso` | Notificación automática de un usuario: es la bandeja (F-12) y el historial. Una corrección llena `retirado_en` en el aviso equivocado y crea el de corrección. Se borra a los 90 días. | RN-53, V-06, N-09, N-16 |
| `envio_push` | Resultado de cada push con Google o Apple. Se borra con su aviso. | N-14 |
| `mensaje` | Texto escrito por una persona. **Nunca se borra** (RN-54). El `alcance` dice a quién se mandó; los destinatarios concretos quedan en `mensaje_destinatario`, calculados en el momento de mandarlo. Una respuesta es un mensaje con `responde_a_id` y un solo destinatario, el autor del original. | RN-54, RN-55, N-10 a N-13, N-17, F-18 |
| `mensaje_destinatario` | Quién lo recibió y quién lo leyó ("Leído por 12 de 15"). | N-19 |
| `mensaje_rapido` | Frases listas: las generales (`empresa_id` null) y las de cada empresa. | N-12, V-19 |

Tipos de aviso (`aviso.tipo` y `preferencia_aviso.tipo_aviso`): `salio_micro`, `llegando`, `subio`, `no_esta`, `bajo`, `llego_destino`, `salio_destino`, `demorado`, `correccion`, `viaje_cancelado`, `ausencia`, `domicilios_cargados`, `domicilio_cambiado`, `domicilio_de_un_dia`, `posible_duplicado`, `recorrido_sin_conductor`, `mensaje`, `cuota_recordatorio`, `cuota_al_dia`, `cambio_de_franja`, `membresia_recordatorio`.

## 7. Mensualidades (cuotas de las familias)

Módulo C. Solo se usa si la empresa prende el módulo (RN-60).

```mermaid
erDiagram
    configuracion_cuotas {
        uuid empresa_id PK, FK
        bool activo "arranca apagado (C-01)"
        tinyint dia_vencimiento "por defecto de la empresa (C-02)"
        tinyint dias_aviso_previo "para Por vencer (C-03)"
        bool recordar_el_dia
        tinyint repetir_cada_dias "mientras siga vencida (C-06)"
        time hora_recordatorio
        text texto_recordatorio "C-07"
        enum permiso_conductor "ninguno, ver, registrar (C-12)"
    }
    pago_cuota {
        uuid id PK
        uuid familia_id FK
        char mes "AAAA-MM"
        date pagado_el
        varchar nota
        uuid registrado_por FK
        datetime deshecho_en
        uuid deshecho_por FK
        uuid mes_vigente UK "columna generada: un pago vigente por familia y mes"
    }
    recordatorio_cuota {
        uuid id PK
        uuid familia_id FK
        char mes
        enum tipo "previo, del_dia, vencida"
        datetime enviado_en
    }
    familia ||--o{ pago_cuota : "paga"
    familia ||--o{ recordatorio_cuota : "recibe"
```

| Tabla | Para qué | Reglas que cuida |
|---|---|---|
| `configuracion_cuotas` | Una fila por empresa con todo lo del módulo. Apagarlo oculta las pantallas pero no borra nada. | RN-60, RN-64, C-01, C-06, C-07, C-12 |
| `pago_cuota` | Un mes pagado. Sin monto (D-30). Deshacer llena `deshecho_en` en lugar de borrar, así queda el historial (C-10). | RN-61, C-04, C-10 |
| `recordatorio_cuota` | Lo que ya se mandó, para no repetir un recordatorio. | C-06, C-08 |

El estado de cada familia (**Al día**, **Por vencer** o **Vencida**) no se guarda: sale del día de vencimiento (el de la familia o el de la empresa), de `dias_aviso_previo` y de los meses pagados (RN-62).

## 8. Membresía (lo que la empresa le paga al sistema)

Módulos P-05 a P-07 y P-14 a P-18.

```mermaid
erDiagram
    franja {
        uuid id PK
        int desde_pasajeros
        int hasta_pasajeros "null: sin tope"
        decimal precio_usd
        date vigente_desde
        date vigente_hasta "null: vigente"
    }
    periodo_membresia {
        uuid id PK
        uuid empresa_id FK
        char mes "AAAA-MM, único por empresa"
        uuid franja_id FK "la más alta que alcanzó en el mes"
        int pasajeros_maximo
        decimal monto_usd
        date vence_el "día de pago del mes siguiente (RN-13)"
        enum estado "en_curso, cerrado"
    }
    pago_membresia {
        uuid id PK
        uuid periodo_id FK
        enum forma "manual; después, en_linea (X-05)"
        date pagado_el
        varchar referencia
        uuid registrado_por FK
        datetime deshecho_en
    }
    franja ||--o{ periodo_membresia : "precio de"
    periodo_membresia ||--o{ pago_membresia : "se paga con"
```

| Tabla | Para qué | Reglas que cuida |
|---|---|---|
| `franja` | Precio por cantidad de pasajeros activos, con vigencia. Dos franjas vigentes a la vez no pueden cubrir la misma cantidad: para cambiar un precio se cierra una y se crea otra. | RN-11, P-05 |
| `periodo_membresia` | Un mes de una empresa. Mientras el mes está `en_curso`, al activar un pasajero se cuenta y, si hace falta, sube la franja; nunca baja. Al cerrar el mes queda `cerrado`, con su monto. Está pagado si tiene un pago vigente. | RN-10, RN-12, RN-14, P-06, P-07 |
| `pago_membresia` | Cómo se pagó. En la versión 1 siempre `manual`. El cobro en línea va a ser otra `forma`, sin cambiar la tabla. | RN-12, P-18 |

## 9. Sistema y auditoría

Módulos P-09, E-09 y P-12.

```mermaid
erDiagram
    parametro {
        varchar clave PK
        varchar valor
        varchar valor_por_defecto
        enum tipo "entero, decimal, texto"
        varchar unidad "segundos, minutos, metros, días"
        varchar descripcion
        uuid actualizado_por FK
    }
    registro_auditoria {
        bigint id PK
        uuid empresa_id FK "null en cambios del sistema"
        uuid usuario_id FK
        bool como_admin_sistema "P-12"
        varchar entidad "pasajero, pago_cuota, empresa"
        uuid entidad_id
        varchar accion "baja, cambio, correccion, pago"
        json valor_anterior
        json valor_nuevo
        datetime creado_en
    }
```

| Tabla | Para qué | Reglas que cuida |
|---|---|---|
| `parametro` | Los 11 parámetros del documento 5 (intervalo del GPS, minutos de "llegando", retención, días de prueba, etc.). Se leen con caché corta, así un cambio vale sin sacar una versión nueva. | RNF-14, P-09 |
| `registro_auditoria` | Toda baja y todo cambio importante, con el valor anterior y el nuevo. Marca si lo hizo el administrador del sistema entrando a una empresa. **No** se borra a los 90 días. | RN-71, E-09, P-12 |

Parámetros (`parametro.clave`): `gps_intervalo_segundos` (5), `llegando_minutos` (5), `llegando_metros_respaldo` (200), `demorado_minutos` (15), `destino_radio_metros` (50), `retencion_dias` (90), `prueba_dias` (30), `membresia_dia_pago` (10), `membresia_dias_gracia` (5), `invitacion_dias` (7), `marca_espera_segundos` (8).

## 10. Índices y restricciones que importan

| Dónde | Restricción | Por qué |
|---|---|---|
| `usuario` | único `email` | RN-74 |
| `identidad_externa` | único `(proveedor, sujeto)` | A-17 |
| `vinculo_empresa` | único `(usuario_id, empresa_id, rol)` | A-02 |
| `familia_integrante` | único `(familia_id, usuario_id)` | Una persona, un rol por familia |
| `pasajero` | único `(empresa_id, documento)` | RN-20 |
| `plan_semanal` | único `(pasajero_id, dia_semana, sentido)` | RN-24 |
| `parada` | único `(recorrido_id, orden)` | R-01 |
| `parada_domicilio` | único `(recorrido_id, domicilio_id)` (con `recorrido_id` copiado) | Un domicilio, una parada por recorrido |
| `vehiculo` | único `(empresa_id, matricula)` | E-03 |
| `empresa` | único `(pais, identificacion_fiscal)` | P-04 |
| `viaje` | único `recorrido_en_curso` (columna generada) | RN-40, V-03 |
| `viaje` | índice `(empresa_id, fecha)` y `(estado)` | Hoy, flota en vivo, cierre de viajes viejos |
| `viaje_evento` | único `id_cliente` | V-07 |
| `viaje_pasajero` | único `(viaje_id, pasajero_id)` | Un pasajero, una vez por viaje |
| `ubicacion` | índice `(viaje_id, registrada_en)` | Camino del viaje, borrado |
| `aviso` | índice `(usuario_id, creado_en)` | Bandeja |
| `pago_cuota` | único `mes_vigente` (columna generada) | Un pago vigente por familia y mes |
| `periodo_membresia` | único `(empresa_id, mes)` | P-06 |
| Todas las tablas con `empresa_id` | índice por `empresa_id` | RN-08: toda consulta filtra por empresa |

## 11. Qué cambia respecto de la base actual

| Hoy | En el proyecto actualizado | Por qué |
|---|---|---|
| `membresia` (usuario, empresa y rol) | `vinculo_empresa` para administrador y conductor; `familia_integrante` para la familia | Glosario: "membresía" es solo lo que la empresa le paga al sistema |
| Rol `empresa` | Rol `administrador` | D-29 |
| Rol `padre` y `padre_pasajero` | `familia`, `familia_integrante` (responsable o autorizado) y `familia_pasajero` | Familia como unidad de la cuota y autorizados (F-14) |
| `camioneta` | `vehiculo` | Glosario |
| `pasajero.casa` y `casa_vuelta` | `domicilio` (de la familia), `plan_semanal` y `cambio_domicilio_fecha` | D-09, D-41 |
| Asignación a una parada fija | `asignacion` con vigencia; la parada sale del domicilio del día | R-08, R-15 |
| Un destino por recorrido | Varios destinos, como paradas de tipo `destino` | D-03 |
| `suscripcion` y `periodo_suscripcion` | `periodo_membresia` y `pago_membresia`; la franja sube al activar un pasajero | D-35 |
| `notificacion` | `aviso`, con retiro por corrección y control del push | V-06, N-14 |
| `ausencia` de un día | `ausencia` con rango y sentido | RN-46 |
| Retención de 30 días | 90 días, configurable | D-19 |
| No existían | `configuracion_cuotas`, `pago_cuota`, `recordatorio_cuota`, `parametro`, `documento_legal`, `aceptacion_documento`, `registro_auditoria`, `viaje_evento`, `identidad_externa`, `borrador_recorrido`, `solicitud_cambio_domicilio`, `envio_push` | Funcionalidades nuevas de la versión 1 |

## 12. Supuestos a validar

Completé algunos detalles que los documentos 1 a 6 no definían. Son fáciles de cambiar ahora, antes de programar:

| Tema | Supuesto |
|---|---|
| Padres separados | Pueden ser una familia con dos responsables (una cuota) o dos familias con el mismo pasajero (dos cuotas, cada una con sus domicilios). La empresa elige al dar de alta. |
| Autorizados | Un autorizado lo es de toda la familia: ve a todos los hermanos de esa familia, no a uno solo. |
| Domicilios | Son de la familia, así los hermanos los comparten (F-16 pide cargarlos una sola vez). |
| Destino del alta | El destino y el sentido del alta (E-04) se guardan en el pasajero y sirven para armar el plan semanal sugerido cuando la familia carga los domicilios. |
| Bloqueo por intentos (A-07) | Se lleva en memoria, como hoy. Si un día hay más de un servidor, pasa a una tabla o a Redis. |
| Borrador del asistente | Se guarda en el servidor (no solo en el celular), para poder seguirlo desde la web. |
