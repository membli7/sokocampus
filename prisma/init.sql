CREATE DATABASE IF NOT EXISTS soko_integration;
CREATE DATABASE IF NOT EXISTS soko_e2e;
GRANT ALL ON `soko\_integration`.* TO 'soko'@'%';
GRANT ALL ON `soko\_e2e`.* TO 'soko'@'%';
