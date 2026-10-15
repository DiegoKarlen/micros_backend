-- CreateTable
CREATE TABLE `empresa` (
    `id` CHAR(36) NOT NULL,
    `razon_social` VARCHAR(200) NOT NULL,
    `cuit` VARCHAR(13) NOT NULL,
    `email_contacto` VARCHAR(200) NULL,
    `telefono` VARCHAR(30) NULL,
    `estado` ENUM('activa', 'suspendida', 'baja') NOT NULL DEFAULT 'activa',
    `creada_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizada_en` DATETIME(3) NOT NULL,

    UNIQUE INDEX `empresa_cuit_key`(`cuit`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `usuario` (
    `id` CHAR(36) NOT NULL,
    `nombre` VARCHAR(100) NOT NULL,
    `apellido` VARCHAR(100) NOT NULL,
    `email` VARCHAR(200) NOT NULL,
    `telefono` VARCHAR(30) NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `es_admin_sistema` BOOLEAN NOT NULL DEFAULT false,
    `activo` BOOLEAN NOT NULL DEFAULT true,
    `ultimo_acceso` DATETIME(3) NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizado_en` DATETIME(3) NOT NULL,

    UNIQUE INDEX `usuario_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `membresia` (
    `id` CHAR(36) NOT NULL,
    `usuario_id` CHAR(36) NOT NULL,
    `empresa_id` CHAR(36) NOT NULL,
    `rol` ENUM('empresa', 'conductor', 'padre') NOT NULL,
    `activa` BOOLEAN NOT NULL DEFAULT true,
    `creada_por` CHAR(36) NULL,
    `creada_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `membresia_empresa_id_idx`(`empresa_id`),
    INDEX `membresia_usuario_id_idx`(`usuario_id`),
    UNIQUE INDEX `membresia_usuario_id_empresa_id_rol_key`(`usuario_id`, `empresa_id`, `rol`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invitacion` (
    `id` CHAR(36) NOT NULL,
    `empresa_id` CHAR(36) NOT NULL,
    `email` VARCHAR(200) NULL,
    `telefono` VARCHAR(30) NULL,
    `rol` ENUM('empresa', 'conductor', 'padre') NOT NULL,
    `token` VARCHAR(100) NOT NULL,
    `invitado_por` CHAR(36) NOT NULL,
    `vence_en` DATETIME(3) NOT NULL,
    `aceptada_en` DATETIME(3) NULL,
    `creada_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `invitacion_token_key`(`token`),
    INDEX `invitacion_empresa_id_idx`(`empresa_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `dispositivo` (
    `id` CHAR(36) NOT NULL,
    `usuario_id` CHAR(36) NOT NULL,
    `plataforma` ENUM('android', 'ios') NOT NULL,
    `token_push` VARCHAR(255) NOT NULL,
    `ultimo_uso` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `dispositivo_token_push_key`(`token_push`),
    INDEX `dispositivo_usuario_id_idx`(`usuario_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `franja_precio` (
    `id` CHAR(36) NOT NULL,
    `desde_pasajeros` INTEGER NOT NULL,
    `hasta_pasajeros` INTEGER NULL,
    `precio_mensual` DECIMAL(12, 2) NOT NULL,
    `moneda` CHAR(3) NOT NULL DEFAULT 'ARS',
    `vigente_desde` DATE NOT NULL,
    `vigente_hasta` DATE NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `periodo_suscripcion` (
    `id` CHAR(36) NOT NULL,
    `empresa_id` CHAR(36) NOT NULL,
    `periodo` CHAR(7) NOT NULL,
    `pasajeros_activos` INTEGER NOT NULL,
    `franja_id` CHAR(36) NOT NULL,
    `monto` DECIMAL(12, 2) NOT NULL,
    `estado_pago` ENUM('pendiente', 'pagado') NOT NULL DEFAULT 'pendiente',
    `pagado_en` DATE NULL,
    `nota` TEXT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizado_en` DATETIME(3) NOT NULL,

    INDEX `periodo_suscripcion_franja_id_idx`(`franja_id`),
    UNIQUE INDEX `periodo_suscripcion_empresa_id_periodo_key`(`empresa_id`, `periodo`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `camioneta` (
    `id` CHAR(36) NOT NULL,
    `empresa_id` CHAR(36) NOT NULL,
    `patente` VARCHAR(10) NOT NULL,
    `marca_modelo` VARCHAR(100) NULL,
    `capacidad` INTEGER NOT NULL,
    `activa` BOOLEAN NOT NULL DEFAULT true,
    `creada_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizada_en` DATETIME(3) NOT NULL,

    INDEX `camioneta_empresa_id_idx`(`empresa_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `destino` (
    `id` CHAR(36) NOT NULL,
    `empresa_id` CHAR(36) NOT NULL,
    `nombre` VARCHAR(150) NOT NULL,
    `tipo` ENUM('escuela', 'club', 'otro') NOT NULL,
    `direccion` VARCHAR(255) NOT NULL,
    `lat` DECIMAL(10, 7) NOT NULL,
    `lng` DECIMAL(10, 7) NOT NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizado_en` DATETIME(3) NOT NULL,

    INDEX `destino_empresa_id_idx`(`empresa_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recorrido` (
    `id` CHAR(36) NOT NULL,
    `empresa_id` CHAR(36) NOT NULL,
    `nombre` VARCHAR(150) NOT NULL,
    `sentido` ENUM('ida', 'vuelta') NOT NULL,
    `destino_id` CHAR(36) NOT NULL,
    `conductor_id` CHAR(36) NULL,
    `camioneta_id` CHAR(36) NULL,
    `hora_aproximada` TIME(0) NOT NULL,
    `dias_semana` VARCHAR(20) NOT NULL,
    `activo` BOOLEAN NOT NULL DEFAULT true,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizado_en` DATETIME(3) NOT NULL,

    INDEX `recorrido_empresa_id_idx`(`empresa_id`),
    INDEX `recorrido_destino_id_idx`(`destino_id`),
    INDEX `recorrido_conductor_id_idx`(`conductor_id`),
    INDEX `recorrido_camioneta_id_idx`(`camioneta_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `parada` (
    `id` CHAR(36) NOT NULL,
    `recorrido_id` CHAR(36) NOT NULL,
    `orden` INTEGER NOT NULL,
    `tipo` ENUM('casa', 'destino') NOT NULL,
    `direccion` VARCHAR(255) NOT NULL,
    `lat` DECIMAL(10, 7) NOT NULL,
    `lng` DECIMAL(10, 7) NOT NULL,
    `hora_estimada` TIME(0) NULL,

    UNIQUE INDEX `parada_recorrido_id_orden_key`(`recorrido_id`, `orden`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pasajero` (
    `id` CHAR(36) NOT NULL,
    `empresa_id` CHAR(36) NOT NULL,
    `nombre` VARCHAR(100) NOT NULL,
    `apellido` VARCHAR(100) NOT NULL,
    `fecha_nacimiento` DATE NULL,
    `observaciones` TEXT NULL,
    `activo` BOOLEAN NOT NULL DEFAULT true,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `actualizado_en` DATETIME(3) NOT NULL,

    INDEX `pasajero_empresa_id_idx`(`empresa_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `padre_pasajero` (
    `padre_id` CHAR(36) NOT NULL,
    `pasajero_id` CHAR(36) NOT NULL,
    `parentesco` VARCHAR(50) NULL,

    INDEX `padre_pasajero_pasajero_id_idx`(`pasajero_id`),
    PRIMARY KEY (`padre_id`, `pasajero_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `pasajero_recorrido` (
    `id` CHAR(36) NOT NULL,
    `pasajero_id` CHAR(36) NOT NULL,
    `recorrido_id` CHAR(36) NOT NULL,
    `parada_id` CHAR(36) NOT NULL,
    `activo` BOOLEAN NOT NULL DEFAULT true,
    `desde` DATE NULL,
    `hasta` DATE NULL,

    INDEX `pasajero_recorrido_pasajero_id_idx`(`pasajero_id`),
    INDEX `pasajero_recorrido_recorrido_id_idx`(`recorrido_id`),
    INDEX `pasajero_recorrido_parada_id_idx`(`parada_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `viaje` (
    `id` CHAR(36) NOT NULL,
    `recorrido_id` CHAR(36) NOT NULL,
    `conductor_id` CHAR(36) NOT NULL,
    `camioneta_id` CHAR(36) NULL,
    `fecha` DATE NOT NULL,
    `estado` ENUM('en_curso', 'finalizado', 'cancelado') NOT NULL DEFAULT 'en_curso',
    `iniciado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `llegada_destino_en` DATETIME(3) NULL,
    `finalizado_en` DATETIME(3) NULL,

    INDEX `viaje_recorrido_id_fecha_idx`(`recorrido_id`, `fecha`),
    INDEX `viaje_conductor_id_idx`(`conductor_id`),
    INDEX `viaje_camioneta_id_idx`(`camioneta_id`),
    INDEX `viaje_fecha_idx`(`fecha`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `viaje_pasajero` (
    `id` CHAR(36) NOT NULL,
    `viaje_id` CHAR(36) NOT NULL,
    `pasajero_id` CHAR(36) NOT NULL,
    `parada_id` CHAR(36) NULL,
    `estado` ENUM('pendiente', 'subio', 'no_estaba', 'bajo', 'no_viaja') NOT NULL DEFAULT 'pendiente',
    `marcado_en` DATETIME(3) NULL,
    `aviso_llegando_en` DATETIME(3) NULL,

    INDEX `viaje_pasajero_pasajero_id_idx`(`pasajero_id`),
    INDEX `viaje_pasajero_parada_id_idx`(`parada_id`),
    UNIQUE INDEX `viaje_pasajero_viaje_id_pasajero_id_key`(`viaje_id`, `pasajero_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ubicacion` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `viaje_id` CHAR(36) NOT NULL,
    `lat` DECIMAL(10, 7) NOT NULL,
    `lng` DECIMAL(10, 7) NOT NULL,
    `velocidad` DECIMAL(6, 2) NULL,
    `rumbo` INTEGER NULL,
    `registrada_en` DATETIME(3) NOT NULL,

    INDEX `ubicacion_viaje_id_registrada_en_idx`(`viaje_id`, `registrada_en`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ausencia` (
    `id` CHAR(36) NOT NULL,
    `pasajero_id` CHAR(36) NOT NULL,
    `recorrido_id` CHAR(36) NULL,
    `fecha` DATE NOT NULL,
    `avisada_por` CHAR(36) NOT NULL,
    `motivo` VARCHAR(255) NULL,
    `creada_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ausencia_pasajero_id_fecha_idx`(`pasajero_id`, `fecha`),
    INDEX `ausencia_recorrido_id_fecha_idx`(`recorrido_id`, `fecha`),
    INDEX `ausencia_avisada_por_idx`(`avisada_por`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `preferencia_aviso` (
    `usuario_id` CHAR(36) NOT NULL,
    `tipo_aviso` ENUM('viaje_iniciado', 'llegando', 'subio', 'llego_destino', 'bajo', 'mensaje') NOT NULL,
    `activo` BOOLEAN NOT NULL DEFAULT true,
    `minutos_anticipacion` INTEGER NOT NULL DEFAULT 5,

    PRIMARY KEY (`usuario_id`, `tipo_aviso`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notificacion` (
    `id` CHAR(36) NOT NULL,
    `usuario_id` CHAR(36) NOT NULL,
    `tipo_aviso` ENUM('viaje_iniciado', 'llegando', 'subio', 'llego_destino', 'bajo', 'mensaje') NOT NULL,
    `viaje_id` CHAR(36) NULL,
    `pasajero_id` CHAR(36) NULL,
    `mensaje_id` CHAR(36) NULL,
    `texto` VARCHAR(500) NOT NULL,
    `enviada_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `leida_en` DATETIME(3) NULL,

    INDEX `notificacion_usuario_id_enviada_en_idx`(`usuario_id`, `enviada_en`),
    INDEX `notificacion_viaje_id_idx`(`viaje_id`),
    INDEX `notificacion_pasajero_id_idx`(`pasajero_id`),
    INDEX `notificacion_mensaje_id_idx`(`mensaje_id`),
    INDEX `notificacion_enviada_en_idx`(`enviada_en`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mensaje` (
    `id` CHAR(36) NOT NULL,
    `empresa_id` CHAR(36) NOT NULL,
    `autor_id` CHAR(36) NOT NULL,
    `recorrido_id` CHAR(36) NULL,
    `respuesta_a_id` CHAR(36) NULL,
    `mensaje_rapido_id` CHAR(36) NULL,
    `texto` TEXT NOT NULL,
    `enviado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `mensaje_empresa_id_enviado_en_idx`(`empresa_id`, `enviado_en`),
    INDEX `mensaje_autor_id_idx`(`autor_id`),
    INDEX `mensaje_recorrido_id_idx`(`recorrido_id`),
    INDEX `mensaje_respuesta_a_id_idx`(`respuesta_a_id`),
    INDEX `mensaje_mensaje_rapido_id_idx`(`mensaje_rapido_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mensaje_destinatario` (
    `mensaje_id` CHAR(36) NOT NULL,
    `usuario_id` CHAR(36) NOT NULL,
    `leido_en` DATETIME(3) NULL,

    INDEX `mensaje_destinatario_usuario_id_idx`(`usuario_id`),
    PRIMARY KEY (`mensaje_id`, `usuario_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `mensaje_rapido` (
    `id` CHAR(36) NOT NULL,
    `empresa_id` CHAR(36) NULL,
    `texto` VARCHAR(255) NOT NULL,
    `orden` INTEGER NOT NULL DEFAULT 0,

    INDEX `mensaje_rapido_empresa_id_idx`(`empresa_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `membresia` ADD CONSTRAINT `membresia_usuario_id_fkey` FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membresia` ADD CONSTRAINT `membresia_empresa_id_fkey` FOREIGN KEY (`empresa_id`) REFERENCES `empresa`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membresia` ADD CONSTRAINT `membresia_creada_por_fkey` FOREIGN KEY (`creada_por`) REFERENCES `usuario`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invitacion` ADD CONSTRAINT `invitacion_empresa_id_fkey` FOREIGN KEY (`empresa_id`) REFERENCES `empresa`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invitacion` ADD CONSTRAINT `invitacion_invitado_por_fkey` FOREIGN KEY (`invitado_por`) REFERENCES `usuario`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `dispositivo` ADD CONSTRAINT `dispositivo_usuario_id_fkey` FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `periodo_suscripcion` ADD CONSTRAINT `periodo_suscripcion_empresa_id_fkey` FOREIGN KEY (`empresa_id`) REFERENCES `empresa`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `periodo_suscripcion` ADD CONSTRAINT `periodo_suscripcion_franja_id_fkey` FOREIGN KEY (`franja_id`) REFERENCES `franja_precio`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `camioneta` ADD CONSTRAINT `camioneta_empresa_id_fkey` FOREIGN KEY (`empresa_id`) REFERENCES `empresa`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `destino` ADD CONSTRAINT `destino_empresa_id_fkey` FOREIGN KEY (`empresa_id`) REFERENCES `empresa`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recorrido` ADD CONSTRAINT `recorrido_empresa_id_fkey` FOREIGN KEY (`empresa_id`) REFERENCES `empresa`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recorrido` ADD CONSTRAINT `recorrido_destino_id_fkey` FOREIGN KEY (`destino_id`) REFERENCES `destino`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recorrido` ADD CONSTRAINT `recorrido_conductor_id_fkey` FOREIGN KEY (`conductor_id`) REFERENCES `usuario`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recorrido` ADD CONSTRAINT `recorrido_camioneta_id_fkey` FOREIGN KEY (`camioneta_id`) REFERENCES `camioneta`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `parada` ADD CONSTRAINT `parada_recorrido_id_fkey` FOREIGN KEY (`recorrido_id`) REFERENCES `recorrido`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pasajero` ADD CONSTRAINT `pasajero_empresa_id_fkey` FOREIGN KEY (`empresa_id`) REFERENCES `empresa`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `padre_pasajero` ADD CONSTRAINT `padre_pasajero_padre_id_fkey` FOREIGN KEY (`padre_id`) REFERENCES `usuario`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `padre_pasajero` ADD CONSTRAINT `padre_pasajero_pasajero_id_fkey` FOREIGN KEY (`pasajero_id`) REFERENCES `pasajero`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pasajero_recorrido` ADD CONSTRAINT `pasajero_recorrido_pasajero_id_fkey` FOREIGN KEY (`pasajero_id`) REFERENCES `pasajero`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pasajero_recorrido` ADD CONSTRAINT `pasajero_recorrido_recorrido_id_fkey` FOREIGN KEY (`recorrido_id`) REFERENCES `recorrido`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pasajero_recorrido` ADD CONSTRAINT `pasajero_recorrido_parada_id_fkey` FOREIGN KEY (`parada_id`) REFERENCES `parada`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `viaje` ADD CONSTRAINT `viaje_recorrido_id_fkey` FOREIGN KEY (`recorrido_id`) REFERENCES `recorrido`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `viaje` ADD CONSTRAINT `viaje_conductor_id_fkey` FOREIGN KEY (`conductor_id`) REFERENCES `usuario`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `viaje` ADD CONSTRAINT `viaje_camioneta_id_fkey` FOREIGN KEY (`camioneta_id`) REFERENCES `camioneta`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `viaje_pasajero` ADD CONSTRAINT `viaje_pasajero_viaje_id_fkey` FOREIGN KEY (`viaje_id`) REFERENCES `viaje`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `viaje_pasajero` ADD CONSTRAINT `viaje_pasajero_pasajero_id_fkey` FOREIGN KEY (`pasajero_id`) REFERENCES `pasajero`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `viaje_pasajero` ADD CONSTRAINT `viaje_pasajero_parada_id_fkey` FOREIGN KEY (`parada_id`) REFERENCES `parada`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ubicacion` ADD CONSTRAINT `ubicacion_viaje_id_fkey` FOREIGN KEY (`viaje_id`) REFERENCES `viaje`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ausencia` ADD CONSTRAINT `ausencia_pasajero_id_fkey` FOREIGN KEY (`pasajero_id`) REFERENCES `pasajero`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ausencia` ADD CONSTRAINT `ausencia_recorrido_id_fkey` FOREIGN KEY (`recorrido_id`) REFERENCES `recorrido`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ausencia` ADD CONSTRAINT `ausencia_avisada_por_fkey` FOREIGN KEY (`avisada_por`) REFERENCES `usuario`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `preferencia_aviso` ADD CONSTRAINT `preferencia_aviso_usuario_id_fkey` FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notificacion` ADD CONSTRAINT `notificacion_usuario_id_fkey` FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notificacion` ADD CONSTRAINT `notificacion_viaje_id_fkey` FOREIGN KEY (`viaje_id`) REFERENCES `viaje`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notificacion` ADD CONSTRAINT `notificacion_pasajero_id_fkey` FOREIGN KEY (`pasajero_id`) REFERENCES `pasajero`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notificacion` ADD CONSTRAINT `notificacion_mensaje_id_fkey` FOREIGN KEY (`mensaje_id`) REFERENCES `mensaje`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mensaje` ADD CONSTRAINT `mensaje_empresa_id_fkey` FOREIGN KEY (`empresa_id`) REFERENCES `empresa`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mensaje` ADD CONSTRAINT `mensaje_autor_id_fkey` FOREIGN KEY (`autor_id`) REFERENCES `usuario`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mensaje` ADD CONSTRAINT `mensaje_recorrido_id_fkey` FOREIGN KEY (`recorrido_id`) REFERENCES `recorrido`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mensaje` ADD CONSTRAINT `mensaje_respuesta_a_id_fkey` FOREIGN KEY (`respuesta_a_id`) REFERENCES `mensaje`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mensaje` ADD CONSTRAINT `mensaje_mensaje_rapido_id_fkey` FOREIGN KEY (`mensaje_rapido_id`) REFERENCES `mensaje_rapido`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mensaje_destinatario` ADD CONSTRAINT `mensaje_destinatario_mensaje_id_fkey` FOREIGN KEY (`mensaje_id`) REFERENCES `mensaje`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mensaje_destinatario` ADD CONSTRAINT `mensaje_destinatario_usuario_id_fkey` FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `mensaje_rapido` ADD CONSTRAINT `mensaje_rapido_empresa_id_fkey` FOREIGN KEY (`empresa_id`) REFERENCES `empresa`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
