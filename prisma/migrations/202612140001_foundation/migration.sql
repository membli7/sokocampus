CREATE TABLE `WorkerHeartbeat` (
    `name` VARCHAR(64) NOT NULL,
    `lastSeenAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
