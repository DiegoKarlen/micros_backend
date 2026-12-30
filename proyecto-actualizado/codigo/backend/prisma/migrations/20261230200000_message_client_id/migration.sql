-- El celular del conductor manda los mensajes rápidos con un clientId: repetir el envío (sin señal) no duplica el mensaje (V-19, V-13).
ALTER TABLE `message` ADD COLUMN `client_id` CHAR(36) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `message_client_id_key` ON `message`(`client_id`);
