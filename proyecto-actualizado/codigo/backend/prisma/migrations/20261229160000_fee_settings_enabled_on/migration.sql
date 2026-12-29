-- El día en que la empresa prendió las mensualidades por primera vez: se debe desde ahí (D-51).
ALTER TABLE `fee_settings` ADD COLUMN `enabled_on` DATE NULL;
