-- AlterTable
ALTER TABLE `usuario` ADD COLUMN `token_version` INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE `token_renovacion` (
    `id` CHAR(36) NOT NULL,
    `usuario_id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `token_version` INTEGER NOT NULL,
    `vence_en` DATETIME(3) NOT NULL,
    `revocado_en` DATETIME(3) NULL,
    `rotado_en` DATETIME(3) NULL,
    `agente_usuario` VARCHAR(255) NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `token_renovacion_token_hash_key`(`token_hash`),
    INDEX `token_renovacion_usuario_id_idx`(`usuario_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recuperacion_contrasena` (
    `id` CHAR(36) NOT NULL,
    `usuario_id` CHAR(36) NOT NULL,
    `token_hash` CHAR(64) NOT NULL,
    `vence_en` DATETIME(3) NOT NULL,
    `usado_en` DATETIME(3) NULL,
    `creado_en` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `recuperacion_contrasena_token_hash_key`(`token_hash`),
    INDEX `recuperacion_contrasena_usuario_id_idx`(`usuario_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `token_renovacion` ADD CONSTRAINT `token_renovacion_usuario_id_fkey` FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recuperacion_contrasena` ADD CONSTRAINT `recuperacion_contrasena_usuario_id_fkey` FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
