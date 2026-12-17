-- Sin usuario: el cambio lo hizo el sistema (una tarea programada, como el fin de la prueba) y la
-- API lo muestra como «Sistema» (E-09, doc 7, 17/12).
ALTER TABLE `change_log` MODIFY `user_id` BIGINT NULL;
