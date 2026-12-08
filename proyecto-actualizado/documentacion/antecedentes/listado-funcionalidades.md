# Listado de funcionalidades · App de micros escolares (versión nueva)

30 de noviembre de 2026 · Segunda versión, con las respuestas de Diego a las preguntas abiertas. Para revisar entre Diego y Fernando.

Este listado dice **qué** tiene la app. Para ver **cómo la usa cada persona**, paso a paso, leé primero los [flujos principales](flujos-principales.md).

## Cómo leer este listado

Cada funcionalidad tiene un estado respecto de la versión actual de MICROS:

- **Se mantiene**: ya existe y pasa igual a la versión nueva.
- **Cambia**: existe, pero hay que rehacerla o ampliarla.
- **Nueva**: no existe hoy.

La columna "Origen" dice de dónde sale cuando no es algo que ya existe: **Reunión** es lo que Diego agregó sobre usabilidad para gente arriba de la camioneta, **P1**, **P2** y **P3** son los tres puntos de la reunión (creación guiada de recorridos, varias escuelas por recorrido y mensualidades de los padres), **VEC** es lo que conviene traer según la comparativa, y **Alcance** es el documento de alcance del 15 de octubre.

Fuentes: la comparativa "VEC vs MICROS" (18/11), el alcance (15/10), las guías de prueba, y una revisión del código actual de `micros_backend`, `micros_frontend` y `micros_mobile` (rama `main`, todo lo mergeado hasta "Asistente de recorridos en la app").

## Objetivo

Tomar lo mejor de MICROS y de VEC, sumar lo nuevo y armar un producto mejorado, pensado para gente que está arriba de una camioneta y no siempre se lleva bien con la tecnología. La usabilidad es el criterio que manda: si una funcionalidad no se puede usar sin explicación, no está terminada.

## Resumen de lo nuevo

0. **Uso recontra simple (módulo 0).** Botones grandes, una acción principal por pantalla y nada que obligue a leer un manual, sobre todo para el conductor con el celular en la mano y la camioneta en marcha.
1. **Crear un recorrido sin manual (P1).** Un único camino guiado, igual en la web y en el celular, que arranca en el primer ingreso y termina con el recorrido listo y las familias invitadas. Ese mismo camino sirve para editarlo después, en lugar de las pantallas sueltas de hoy (recorridos, paradas, pasajeros, destinos, camionetas).
2. **Varias escuelas por recorrido (P2).** Cada chico tiene su escuela; el recorrido pasa por varias. Para cada familia, el viaje termina en la escuela de su hijo: ahí recibe "llegó" y deja de ver el micro.
3. **Mensualidades de los padres (P3).** La empresa registra cuánto paga cada familia, cuándo le vence y si está al día. Los padres reciben recordatorios. No se cobra desde la app.
4. **Traídas de VEC.** Corregir una marca retirando el aviso mal enviado, aviso de capacidad al armar, aviso de viaje demorado y consentimiento versionado del padre.
5. **Membresía de los conductores (módulo 13).** Lo que cada conductor le paga al sistema por usar la app, según la cantidad de chicos. No confundir con la mensualidad que la familia le paga al conductor.

---

## 0. Principios de uso (todos los roles, todas las pantallas)

Todo lo de este módulo es **Nueva** u **Cambia**: hoy la app sigue el diseño de MediGest, pensado para usuarios de oficina. Aplica a cada funcionalidad de los módulos siguientes y es criterio de aceptación de cada una.

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Botones grandes en la pantalla del viaje | Cambia | Reunión | Subió, No estaba, Bajó, Llegué a la escuela y Terminar viaje ocupan casi el ancho de la pantalla y se aciertan con el pulgar, con el celular en el aire y la camioneta en movimiento. Tamaño mínimo bien por encima del estándar (al menos 64 px de alto como referencia). |
| Una acción principal por pantalla | Nueva | Reunión, P1 | Cada pantalla tiene un botón principal evidente ("Iniciar viaje", "Siguiente", "Confirmar"); lo secundario queda más chico o en un menú. |
| El conductor ve solo lo que necesita ahora | Cambia | Reunión | Durante el viaje, la parada actual o la próxima en grande, con sus chicos; el resto plegado. Avanza sola a la siguiente parada cuando se marcan todos. |
| Confirmación por color, vibración y sonido | Nueva | Reunión | Al marcar, el chico cambia de color y el celular vibra, así el conductor sabe que quedó sin tener que leer. |
| Deshacer en lugar de "¿Estás seguro?" | Nueva | Reunión, VEC | Las marcas del viaje se hacen con un toque y se corrigen con "Deshacer" durante unos segundos (y "Corregir" después). Las confirmaciones quedan solo para lo que no tiene vuelta atrás, como terminar el viaje. |
| Textos cortos y de todos los días | Cambia | Reunión | "Lo levantás en", "Va a la escuela", "Mandar por WhatsApp". Nada de "destino", "membresía" o "parada a mano" en el camino principal. |
| Letra grande y alto contraste | Cambia | Reunión | Se lee al sol y de un vistazo; respeta el tamaño de letra del celular. |
| Íconos con texto | Nueva | Reunión | Ningún botón importante es solo un ícono. |
| Pantalla del viaje que no se apaga | Nueva | Reunión | Mientras el viaje está en curso y la pantalla del viaje abierta, el celular no se bloquea solo. |
| Funciona sin señal | Se mantiene | | Las marcas y las posiciones quedan guardadas y se mandan cuando vuelve la señal, sin que el conductor tenga que hacer nada. |
| Mensajes rápidos en botones grandes | Cambia | Reunión | "Vamos con 10 minutos de demora" se manda con un toque, sin teclado. |
| Errores que dicen qué hacer | Cambia | Reunión | "No hay señal, lo mandamos cuando vuelva" en lugar de códigos o mensajes técnicos. |
| Prueba con usuarios reales | Nueva | Reunión, P1 | Antes de dar por terminada una pantalla, la prueba un conductor o un padre que no conoce la app. |

## 1. Acceso y cuenta (todos los roles)

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Ingreso con email y contraseña | Se mantiene | | Bloqueo a los 5 intentos fallidos por email (30 por IP) en 15 minutos; mismo mensaje si el email no existe o la contraseña está mal. |
| Sesión que se renueva sola | Se mantiene | | Sesión corta que se renueva en segundo plano; si detecta un token robado, cierra todas las sesiones. |
| Recuperar contraseña por email | Se mantiene | | Link de un solo uso que vence en 1 hora; al restablecer se cierran todas las sesiones. Hoy no salen emails reales: falta el servidor de correo. |
| Registro propio del conductor | Nueva | P1 | A confirmar. Para que alguien pueda "bajarse la app y armar un recorrido" sin esperar al administrador, el conductor se registra solo desde la app (nombre, celular, email y contraseña) y queda como su propia empresa, con período de prueba. El administrador puede suspenderlo después. |
| Alta solo por invitación con link | Cambia | P1 | Hoy nadie se registra solo. Se mantiene para padres, choferes empleados y responsables de empresa. El link vence a los 7 días, se usa una vez y se puede mandar por WhatsApp. Si la invitación no tiene email, quien acepta pone el suyo. |
| Un usuario en varias empresas y con varios roles | Se mantiene | | Por ejemplo, padre en una empresa y conductor en otra, o dueño que también maneja. Con varias empresas se elige con cuál trabajar. |
| Aceptar la invitación en la web o en la app | Se mantiene | | Links `micros://` que abren la app; en Android la web ofrece "Abrir en la app". |
| Mi perfil: nombre, apellido y teléfono | Se mantiene | | El email no se cambia. |
| Cambiar contraseña | Se mantiene | | Cierra las otras sesiones. |
| Cerrar sesión en todos los dispositivos | Se mantiene | | Hoy existe en la API; conviene sumarlo a la pantalla de perfil. |
| Borrar mi cuenta | Se mantiene | | Lo exige Google Play. Deja el usuario anónimo; no se puede si es el único responsable de una empresa o tiene un viaje en curso. |
| Política de privacidad y términos | Se mantiene | | Links en el ingreso, el perfil, borrar cuenta y el permiso de ubicación. Falta la revisión de un abogado. |
| Consentimiento versionado del padre | Nueva | VEC | Al aceptar la invitación y vincularse con su hijo, el padre acepta la versión vigente de los términos y del uso de la ubicación. Si cambia la versión, se le vuelve a pedir. Queda registrado quién aceptó qué versión y cuándo. |

## 2. Administrador del sistema

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Alta de empresas con su responsable | Se mantiene | | Con país, zona horaria sugerida e identificación fiscal (única por país). El responsable recibe la invitación. |
| Suspender, reactivar y dar de baja una empresa | Se mantiene | | Suspender corta solo el acceso a esa empresa: quien tenga otras empresas activas sigue entrando. |
| Reenviar la invitación del responsable | Se mantiene | | |
| Entrar a una empresa y manejarla como ella | Se mantiene | | Selector de empresa en la barra superior. |
| Ver todos los micros en vivo, de todas las empresas | Se mantiene | | |
| Franjas de precio por cantidad de chicos | Se mantiene | | En dólares, con vigencia; no se pueden superponer. Definen el precio de la membresía de los conductores (módulo 13). |
| Membresía de cada conductor | Cambia | Reunión | Hoy se llama "suscripción de la empresa". Pasa a ser la membresía del conductor, con su estado y vencimiento (módulo 13). Monto al momento, cierre mensual automático, marcar como pagada. |
| Configurar la versión de términos y consentimiento | Nueva | VEC | Publicar una versión nueva y ver quién la aceptó. |

## 3. Empresa: puesta en marcha y datos básicos

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Primer ingreso guiado | Nueva | P1 | Al entrar por primera vez, la empresa (o el conductor independiente) ve una sola acción: "Armá tu primer recorrido", que lleva al flujo del módulo 4. Nada de menús vacíos. |
| Pantallas vacías que dicen qué hacer | Nueva | P1 | Cada listado sin datos explica en una línea para qué sirve y ofrece el paso siguiente. |
| Camionetas | Cambia | P1 | Hoy es un ABM aparte. Pasa a crearse principalmente dentro del flujo de recorrido (patente y lugares) y queda un listado para editarlas. Se mantiene el chofer habitual y que lo usado no se borra, se desactiva. |
| Escuelas y destinos | Cambia | P1, P2 | Igual que las camionetas: se crean al armar el recorrido buscándolas por nombre, con un listado para editarlas. Un recorrido puede tener varias (módulo 4). |
| Conductores | Se mantiene | | Alta por invitación con link por WhatsApp; activar o desactivar. |
| "Yo manejo" | Se mantiene | | Quien arma el recorrido puede quedar como conductor; cubre al conductor independiente. |
| Buscador de lugares con sugerencias | Se mantiene | | Busca por nombre o dirección mientras se escribe, prioriza el país de la empresa, y el punto se corrige tocando el mapa. |
| Mapas intercambiables (OpenStreetMap gratis o Google con clave) | Se mantiene | | |
| Varios países, zona horaria y moneda | Se mantiene | | "Hoy" se calcula en la zona de la empresa; los montos del sistema en USD. |
| Gestión desde la web y desde el celular | Cambia | P1, Alcance | Hoy el celular de la empresa solo tiene "Chicos", "Agregar un chico" y el asistente; editar, familia y el resto quedan en la web. La versión nueva tiene que permitir el flujo completo de recorridos y chicos desde el celular. |

## 4. Recorridos: creación guiada y varias escuelas

Este es el módulo que más cambia. Hoy existen todos los conceptos (asistente en web y app, editor de paradas, pasajeros con casa, destinos, camionetas), pero repartidos en varias pantallas y sin un camino claro.

### 4.1 Flujo guiado de creación (P1)

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Un único flujo "Crear recorrido" | Cambia | P1 | Reemplaza al asistente actual y a la creación manual. Pasos cortos con lenguaje de todos los días: 1) a qué escuelas va, 2) qué chicos lleva y dónde vive cada uno, 3) horarios y días, 4) camioneta y quién maneja, 5) revisar en el mapa, 6) invitar a las familias. |
| Indicador de avance y volver atrás | Nueva | P1 | Se ve en qué paso está y cuántos faltan; se puede volver sin perder lo cargado. |
| Guardar a medias y seguir después | Nueva | P1 | Un recorrido sin terminar queda como borrador. |
| Valores por defecto razonables | Cambia | P1 | Lunes a viernes, ida y vuelta, el chofer habitual de la camioneta, la hora estimada de cada parada. Hoy algunos existen en el asistente; se completan. |
| Ida y vuelta juntas | Se mantiene | | El flujo arma los dos sentidos a la vez; la vuelta en orden inverso, solo con quienes viajan en ella. |
| Cada chico: ida y vuelta, solo ida o solo vuelta | Se mantiene | | |
| La parada sale de la casa del chico | Cambia | P2 | La casa se busca, se marca en el mapa o se toma con "Estoy en la puerta de la casa" (GPS del celular). Hoy hay una casa y otra opcional para la vuelta; pasa a haber varias (ver 4.3). |
| Hermanos comparten parada | Se mantiene | | Casas a menos de 30 m comparten parada. |
| Orden automático de las paradas | Se mantiene | | Se ordenan solas y se corrigen con flechas o arrastrando. |
| Vista previa en el mapa antes de confirmar | Cambia | P1 | Hoy el mapa se arma en vivo. Se suma un último paso de revisión: recorrido completo, paradas, escuelas, horarios y ocupación, con "Confirmar". |
| Aviso de capacidad | Cambia | VEC | Hoy se muestra la ocupación. Pasa a advertir de forma clara si hay más chicos que lugares en algún tramo. |
| Invitar a las familias al terminar | Se mantiene | | Un link por familia (los hermanos comparten el de su padre) con "Mandar por WhatsApp" y copiar. |
| Ayuda en contexto | Nueva | P1 | Un texto corto en cada paso ("¿Qué es una parada?"), sin mandar a un manual. |
| Editar un recorrido con el mismo flujo | Nueva | P1 | Agregar o sacar un chico, cambiar horarios, cambiar camioneta o sumar una escuela usando los mismos pasos, en lugar de saltar entre recorridos, pasajeros y paradas. |
| Parada a mano | Se mantiene | | Para casos especiales (una esquina donde se juntan varios chicos). Queda como opción avanzada, fuera del camino principal. |
| Agregar un chico a un recorrido existente | Se mantiene | | Entra en el lugar del orden que menos desvío agrega. |
| Días de la semana y hora aproximada | Se mantiene | | |
| Activar y desactivar un recorrido | Se mantiene | | Un recorrido con viajes no se borra. |
| Prueba de usabilidad con alguien que no conoce la app | Nueva | P1 | Criterio de aceptación: una persona nueva descarga la app y arma un recorrido sin ayuda. Proponemos medir el tiempo y dónde se traba. |

### 4.2 Varias escuelas como destino (P2)

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Un recorrido con una o varias escuelas | Nueva | P2 | Hoy el recorrido tiene un solo destino al final. Pasa a tener una o más escuelas, cada una con su lugar en el orden. |
| Cada chico tiene su escuela | Nueva | P2 | Al cargar el chico en el recorrido se elige a qué escuela va. Si el recorrido tiene una sola, se asigna sola. Puede cambiar según el día (ver 4.3). |
| Orden de las escuelas | Nueva | P2 | Se sugiere un orden y se puede cambiar. Las escuelas pueden quedar al final o intercaladas con casas. |
| Horario de entrada y salida por escuela | Nueva | P2 | Cada escuela puede tener su hora; las horas estimadas de las paradas se calculan con eso. |
| Ida: llegada a cada escuela | Nueva | P2 | El conductor marca "Llegué a Escuela A". Los chicos de esa escuela quedan como "bajó en la escuela" y el viaje sigue hacia la siguiente. |
| El viaje termina para cada familia en su escuela | Nueva | P2 | Al llegar a la escuela de su hijo, el padre recibe "Tomás llegó a Escuela A" y deja de ver el micro, aunque el viaje siga hacia otra escuela. |
| Vuelta: subida en cada escuela | Nueva | P2 | El micro levanta en cada escuela a sus chicos y después los deja en sus casas. Decidido el 30/11: para cada familia el viaje de vuelta empieza cuando el micro sale de la escuela de su hijo. Antes no ve el micro ni recibe avisos; ahí recibe "Salió de Escuela B" y lo sigue hasta su casa. |
| Hermanos en escuelas distintas | Nueva | P2 | La familia sigue viendo el viaje hasta que el último de sus hijos llegó a su escuela. |
| Mapa y cuenta de "cuánto falta" por escuela | Cambia | P2 | El padre ve el tramo hasta la escuela de su hijo y la hora estimada de llegada a esa escuela. |
| Historial y exportación por escuela | Cambia | P2 | Mostrar a qué escuela fue cada chico y a qué hora llegó. |

### 4.3 Destino y domicilio según el día

Decidido el 30/11: un chico puede ir a lugares distintos según el día, y volver a casas distintas (por ejemplo, un día a la casa del papá y otro a la de la mamá). Pasa sobre todo en la vuelta.

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Varios domicilios por chico | Nueva | P2 | Dos o más direcciones con un nombre corto ("Casa de mamá", "Casa de papá", "Abuela"). Reemplaza a la casa única y la dirección opcional de vuelta de hoy. Los hermanos que comparten un domicilio comparten parada. |
| Plan semanal del chico | Nueva | P2 | Para cada día y cada sentido: de qué domicilio lo levantan y a qué escuela o lugar va (ida), o de qué escuela sale y a qué domicilio vuelve (vuelta). Se carga como una grilla simple de lunes a domingo, con "igual todos los días" como opción por defecto para no complicar el caso común. |
| Destinos distintos según el día | Nueva | P2 | Por ejemplo, escuela de lunes a viernes y club los miércoles a la vuelta, dentro del mismo recorrido. |
| Paradas del día según el plan | Nueva | P2 | Cada día el recorrido incluye solo las paradas y escuelas que corresponden a ese día; el orden y las horas estimadas se recalculan. Al iniciar el viaje se copia el plan del día. |
| El conductor ve solo lo de hoy | Nueva | P2 | La lista del viaje muestra las paradas y chicos de ese día, con la dirección correcta, sin que el conductor tenga que saber qué día va a cada casa. |
| El padre ve su parada del día | Nueva | P2 | En "Mis hijos" y en el viaje, la parada y el destino que corresponden a hoy. Cada padre recibe los avisos de la parada donde se deja al chico ese día. |
| Cambio puntual para una fecha | Nueva (después) | P2 | Decidido el 30/11: queda afuera de esta versión para simplificar. Ejemplo: "Mañana vuelve a lo de la abuela", sin tocar el plan semanal. |

## 5. Chicos y familias

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Ficha del chico | Se mantiene | | Nombre, apellido, casa en el mapa, recorridos ("Lo levantan 2º") y familia. |
| Escuela, domicilios y plan semanal del chico | Nueva | P2 | Se muestran y editan en la ficha (ver 4.3). |
| Cambiar un domicilio y que la parada se mueva sola | Se mantiene | | Aplica a cada uno de sus domicilios. |
| Cambiar en qué recorridos va | Se mantiene | | |
| Vigencia de la asignación (desde y hasta) | Cambia | | Existe en la base pero no en pantalla. Útil para altas y bajas a mitad de mes. |
| Baja de un chico | Se mantiene | | Baja lógica: deja de contar para la membresía del conductor y sale de sus recorridos. |
| Familia del chico | Se mantiene | | Quién ya usa la app y quién está invitado; reenviar por WhatsApp, cancelar, vincular a alguien que ya tiene cuenta, parentesco. |
| Un chico con varios padres y en varios recorridos | Se mantiene | | Incluso de camionetas distintas (escuela en una, club en otra). |
| Alta de chicos y padres por el conductor | Cambia | Alcance | El alcance dice que el flujo normal es que el conductor los dé de alta. Hoy el conductor puede hacerlo solo desde la web. En la versión nueva tiene que poder desde el celular, en sus recorridos. |
| Importación masiva desde planilla | Nueva (después) | Alcance | Quedó para después en el alcance. |

## 6. Mensualidades de los padres (P3)

Módulo nuevo. Es la cuota que cada familia le paga a la empresa de micros, no la membresía que el conductor le paga al sistema (módulo 13). La app solo registra y recuerda; el cobro se hace por fuera.

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| La mensualidad es por familia | Nueva | P3 | Decidido el 30/11: una sola cuota por familia, sin importar cuántos padres usen la app. Los hermanos van en la misma cuota; el monto se ajusta a mano. La familia agrupa a los padres y chicos vinculados entre sí. |
| Configurar la mensualidad de cada familia | Nueva | P3 | Monto, moneda y día de vencimiento, configurable para cada familia. Valores por defecto de la empresa para no cargarlo uno por uno. |
| Estado de cada familia: al día, por vencer o vencido | Nueva | P3 | Se calcula con la fecha de vencimiento y los pagos registrados. |
| Registrar un pago | Nueva | P3 | La empresa (o el conductor, si la empresa lo habilita) marca el mes como pagado, con fecha, monto, medio (efectivo, transferencia…) y una nota. Se puede deshacer. |
| Permiso del conductor sobre mensualidades | Nueva | P3 | Decidido el 30/11: cada empresa elige en un ajuste si sus conductores no ven nada, ven el estado de las familias de sus recorridos, o además registran pagos (por ejemplo, efectivo en la camioneta). El conductor independiente lo tiene todo porque es la empresa. |
| Historial de pagos por familia | Nueva | P3 | |
| Listado de mensualidades | Nueva | P3 | Todas las familias con su estado, filtros (vencidos, por vencer, al día) y exportar a Excel. |
| Recordatorios de vencimiento al padre | Nueva | P3 | Aviso en la app y push unos días antes, el día del vencimiento y después si sigue vencido. La empresa configura cuántos días antes. |
| Aviso fijo de cuota vencida | Nueva | P3 | Decidido el 30/11: con la cuota vencida, el padre ve un cartel fijo en "Mis hijos" hasta que la empresa registre el pago. El seguimiento del viaje y los avisos no se limitan. |
| El padre ve su estado | Nueva | P3 | En la app: próxima fecha de vencimiento, monto y si está al día. |
| Resumen para la empresa | Nueva | P3 | Cuántas familias están al día y cuánto falta cobrar en el mes. |

## 7. Conductor: el día y el viaje

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Pestaña "Hoy" con los recorridos del día | Se mantiene | | Con "Iniciar viaje" o "Seguir viaje". |
| Iniciar el viaje | Se mantiene | | Solo un recorrido suyo que se hace hoy; un solo viaje en curso por recorrido. Los chicos con ausencia avisada quedan como "no viaja". Avisa a los padres. |
| Explicación y pedido del permiso de ubicación | Se mantiene | | Pide "en uso" y después "todo el tiempo". |
| GPS en segundo plano cada 5 segundos | Se mantiene | | Con el aviso fijo "Viaje en curso", aun con la pantalla apagada. |
| Cola sin señal | Se mantiene | | Las posiciones se guardan y se mandan cuando vuelve la señal ("N posiciones esperando señal"). |
| Lista por parada, en el orden del recorrido | Cambia | P2 | Con los chicos de cada parada y quién avisó que no viaja. Solo las paradas del día, según el plan de cada chico. |
| Marcar Subió, No estaba y Bajó | Cambia | Reunión | Botones grandes, un toque, con color y vibración (módulo 0). Repetir la misma marca no repite el aviso. |
| Corregir una marca y retirar el aviso mal enviado | Nueva | VEC | Botón explícito "Corregir". Si el aviso ya salió, se retira del historial del padre y se le avisa la corrección. |
| Llegué a destino | Cambia | P2 | Pasa a ser "Llegué a [escuela]", una vez por cada escuela del recorrido. |
| Salí de [escuela] (vuelta) | Nueva | P2 | En la vuelta, al subir a los chicos de una escuela, el conductor toca "Salí de Escuela A": a esos padres les llega el aviso y empiezan a ver el micro. |
| Terminar el viaje | Se mantiene | | Con confirmación; corta el GPS. |
| Cancelar el viaje | Cambia | | Hoy existe solo en la API. Se suma a la pantalla, con aviso a los padres. |
| Mapa simple para el conductor | Nueva | VEC | Decidido el 30/11: entra en esta versión. Ni VEC ni MICROS lo tienen. Mapa con la próxima parada y las que faltan, debajo de los botones grandes para que no estorbe al marcar. |
| Navegar a la próxima parada con Google Maps o Waze | Nueva | | Un botón que abre la app de navegación con la dirección de la parada de ese día. |
| Ver sus recorridos, chicos y padres | Se mantiene | | |
| Historial de sus viajes | Se mantiene | | Hoy solo en la web. |

## 8. Padre: seguimiento del viaje

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| "Mis hijos" con su parada, escuela, conductor y camioneta | Cambia | P2 | Se suma la escuela de cada hijo. |
| Bienvenida en el primer ingreso | Se mantiene | | Una sola vez por celular. |
| Tarjeta "Viaje en curso" | Se mantiene | | |
| Viaje en vivo por socket | Se mantiene | | Indicador "En vivo"; aviso si la ubicación tiene un minuto o más. |
| Qué le pasa a cada hijo y cuánto falta | Cambia | P2 | "El micro va a buscar a Tomás · llega en unos 8 minutos". El cálculo pasa a ser hasta la escuela de su hijo. |
| Mapa con su parada y las ajenas sin dirección | Se mantiene | | Privacidad: nunca ve de quién es cada parada. |
| Línea de tiempo "Cómo va el viaje" | Cambia | P2 | Salida, sus paradas con hora real, paradas ajenas agrupadas y llegada. Termina en la escuela de su hijo. |
| Deja de ver el viaje al llegar su hijo a su escuela | Nueva | P2 | |
| Llamar al conductor | Se mantiene | | |
| Avisar que no viaja | Se mantiene | | Hoy o mañana, un recorrido o todos, con motivo opcional; cancelar mientras no empezó el viaje. Le avisa al conductor. |
| Avisar a la empresa | Se mantiene | | Mensaje a los responsables; la respuesta vuelve a Mensajes. |
| Sumar a otro familiar | Se mantiene | | Nombre y celular; abre WhatsApp con el link. |
| Ver el estado de su mensualidad | Nueva | P3 | Ver módulo 6. |
| Hijos en varias empresas | Se mantiene | | |

## 9. Avisos y notificaciones

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Viaje iniciado / salió de vuelta | Se mantiene | | Uno por padre, con todos sus hijos. |
| Salió de la escuela (vuelta) | Nueva | P2 | Con varias escuelas, el aviso de salida de la vuelta le llega a cada familia cuando el micro sale de la escuela de su hijo, no al iniciar el viaje. |
| Está llegando | Se mantiene | | 5 minutos antes por defecto, configurable por el padre; o a menos de 200 m. |
| Subió, No estaba, Bajó | Se mantiene | | |
| Llegó a la escuela | Cambia | P2 | Solo a los padres de los chicos de esa escuela, al llegar a ella. |
| Mensaje nuevo | Se mantiene | | |
| Al conductor: un chico no viaja | Se mantiene | | |
| Viaje demorado | Nueva | VEC | Si el viaje no empezó a la hora prevista (con un margen configurable), aviso a los padres, y a la empresa si corresponde. |
| Corrección de una marca | Nueva | VEC | Ver módulo 7. |
| Recordatorio de mensualidad | Nueva | P3 | Ver módulo 6. |
| Elegir qué avisos recibir | Se mantiene | | Prender o apagar cada tipo y los minutos de "llegando". |
| Historial de avisos con no leídos | Se mantiene | | Tocar un aviso abre su pantalla. |
| Push con la app cerrada | Cambia | | Está programado, pero falta configurar EAS y Firebase y generar el APK. Hoy los avisos llegan solo con la app abierta. |

## 10. Mensajes

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Del conductor a los padres de un recorrido | Se mantiene | | Con mensajes rápidos para no escribir manejando. |
| De la empresa a un recorrido o a todos los padres | Se mantiene | | |
| Mensaje a un padre puntual | Nueva | Alcance | El alcance lo pide; hoy se manda a un recorrido o a todos. |
| Mensajes a los padres de una escuela | Nueva | P2 | Por ejemplo, "Escuela B sale más tarde hoy". |
| Respuesta privada del padre al autor | Se mantiene | | Los otros padres no la ven. |
| "Leído por X de Y" | Se mantiene | | |
| Mensajes rápidos generales y propios de la empresa | Se mantiene | | Hoy la empresa los gestiona solo en la web. |
| Los mensajes no se borran | Se mantiene | | |
| La empresa lee los mensajes de sus conductores; el admin, todos | Se mantiene | Alcance | |

## 11. Empresa: en vivo e historial

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| En vivo: todos los micros en viaje | Se mantiene | | Con conductor, camioneta, pasajeros por estado y antigüedad de la última ubicación. |
| Detalle de un viaje en vivo | Se mantiene | | El micro sobre el recorrido y el estado de cada chico. |
| En vivo desde el celular de la empresa | Nueva | Alcance | El alcance pide administración también desde el celular; hoy En vivo es solo web. |
| Historial de 30 días con filtros | Se mantiene | | Por fechas y recorrido, con duración y pasajeros por estado. |
| Exportar el historial a Excel | Se mantiene | | Una fila por chico de cada viaje, con tildes. |
| Mi membresía | Cambia | Reunión | Ver módulo 13. |

## 12. Datos, privacidad y operación

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Separación entre empresas | Se mantiene | | Cada empresa ve solo lo suyo; tests de aislamiento. |
| Visibilidad por rol | Se mantiene | | El conductor ve sus recorridos; el padre, sus hijos y su parada. |
| Borrado a los 30 días de ubicaciones, avisos y viajes | Se mantiene | | Y cierre automático de viajes que quedaron abiertos de días anteriores. |
| Emails reales | Cambia | | Falta el servidor de correo; hoy quedan en el log. |
| Servidor en internet | Cambia | | Hoy todo corre en la red local; falta la puesta en producción para usarlo con datos móviles. |
| Simulador de viajes para pruebas | Se mantiene | | Herramienta interna (`npm run simular`), útil para probar sin salir a la calle. |
| Todo en español | Se mantiene | | Textos centralizados para poder traducir más adelante. |

## 13. Membresía de los conductores

Es lo que cada conductor le paga al sistema por usar la app. No es la mensualidad que cada familia le paga al conductor (módulo 6). Paga el conductor dueño de su transporte; si tiene choferes empleados, paga él por todos. Hoy existe como "suscripción de la empresa" por franjas de pasajeros activos: la base se mantiene y se presenta como membresía.

| Funcionalidad | Estado | Origen | Detalle |
|---|---|---|---|
| Precio según la cantidad de chicos | Se mantiene | Reunión | Franjas configurables por el administrador (por ejemplo, de 1 a 10 chicos, de 11 a 50, más de 50). Cuentan los chicos activos al cierre del mes. |
| El conductor ve su membresía | Cambia | Reunión | En la app y en la web: cuántos chicos tiene, en qué franja está, cuánto paga, cuándo vence y si está al día. Hoy existe en la web como "Mi suscripción". |
| Aviso al pasar de franja | Nueva | Reunión | Al sumar un chico que lo pasa a la franja siguiente, el conductor ve cuánto va a pagar desde el mes que viene. |
| Vencimiento y estado de la membresía | Nueva | Reunión | Al día, por vencer o vencida, con fecha de vencimiento por conductor. |
| Recordatorios de vencimiento al conductor | Nueva | Reunión | Aviso en la app y push antes del vencimiento, el día del vencimiento y si sigue vencida. |
| Pago por fuera de la app | Se mantiene | Alcance | El administrador registra el pago (marcar como pagada). Cobro en línea queda para después. |
| Membresía vencida | Cambia | Alcance | Hoy el administrador suspende a mano y nadie de esa empresa entra. Proponemos: aviso fijo al conductor, y suspensión solo pasados unos días y por decisión del administrador. A confirmar. |
| Período de prueba | Nueva | P1 | Propuesta, ligada al registro propio: los primeros días sin costo para que pruebe con sus familias. A confirmar. |
| Historial de membresías | Se mantiene | | Meses anteriores con cantidad de chicos, franja, monto y si se pagó. |

## Lo que no se trae de VEC

- **Códigos de 6 caracteres para vincular padres y choferes.** MICROS ya resuelve el alta con links por WhatsApp, que es más simple para el usuario.
- **Registro libre de empresas con aprobación.** El alcance decidió que las empresas las da de alta el administrador del sistema.
- **Turnos y tramos por niño.** El modelo de recorrido con paradas permite el mapa, el orden y "cuánto falta".

## Preguntas y decisiones

Respondidas por Diego el 30/11, salvo la 7 y las nuevas 8 a 10, que quedan pendientes.

1. ~~**Mensualidad por padre o por familia.**~~ **Respondida el 30/11: por familia.** Una cuota por casa; los hermanos van juntos y los recordatorios les llegan a todos los padres de la familia.
2. ~~**Qué pasa si un padre está vencido.**~~ **Respondida el 30/11: aviso fijo en la app.** Además de los recordatorios, cartel de cuota vencida en "Mis hijos" hasta que se registre el pago; sigue viendo el viaje.
3. ~~**¿El conductor ve las mensualidades y puede registrar pagos?**~~ **Respondida el 30/11: lo decide cada empresa** con un ajuste (no ve, solo ve, o ve y registra).
4. ~~**Vuelta con varias escuelas.**~~ **Respondida el 30/11: el padre ve el viaje recién cuando el micro sale de la escuela de su hijo.**
5. ~~**¿Un chico puede ir a escuelas distintas según el día?**~~ **Respondida el 30/11: sí.** Se elige por día el destino y el domicilio, sobre todo en la vuelta; el chico puede tener dos o más domicilios (ver 4.3). El cambio puntual para una sola fecha queda para más adelante.
6. ~~**Mapa para el conductor.**~~ **Respondida el 30/11: sí, un mapa simple** con la próxima parada y las que faltan, y un botón para navegar con Google Maps o Waze.
7. **Backend: pendiente.** El 30/11 se decidió dejarlo para el documento de requerimientos técnicos (API propia de MICROS o Supabase como VEC). El listado no depende de esto.
8. **Registro propio del conductor.** ¿El conductor se registra solo desde la app, o lo sigue dando de alta el administrador? Proponemos registro propio, porque es lo que permite bajar la app y armar un recorrido enseguida.
9. **Membresía vencida.** ¿Qué pasa si el conductor no paga? Proponemos aviso fijo y suspensión manual por el administrador pasados unos días.
10. **Período de prueba.** ¿Hay unos días gratis al registrarse? ¿Cuántos?
