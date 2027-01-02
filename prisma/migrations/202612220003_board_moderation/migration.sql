-- AlterTable
ALTER TABLE `Membership` ADD COLUMN `boardVerified` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `CampusReport` (
    `postId` CHAR(36) NOT NULL,
    `reporterId` CHAR(36) NOT NULL,
    `cooperativeId` VARCHAR(40) NOT NULL,
    `category` VARCHAR(32) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `closedAt` DATETIME(3) NULL,

    INDEX `CampusReport_postId_cooperativeId_closedAt_idx`(`postId`, `cooperativeId`, `closedAt`),
    INDEX `CampusReport_reporterId_cooperativeId_createdAt_idx`(`reporterId`, `cooperativeId`, `createdAt`),
    INDEX `CampusReport_cooperativeId_closedAt_postId_idx`(`cooperativeId`, `closedAt`, `postId`),
    PRIMARY KEY (`postId`, `reporterId`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CampusBlock` (
    `id` CHAR(36) NOT NULL,
    `cooperativeId` VARCHAR(40) NOT NULL,
    `blockerId` CHAR(36) NOT NULL,
    `blockedId` CHAR(36) NOT NULL,

    INDEX `CampusBlock_blockedId_cooperativeId_blockerId_idx`(`blockedId`, `cooperativeId`, `blockerId`),
    INDEX `CampusBlock_blockerId_cooperativeId_id_idx`(`blockerId`, `cooperativeId`, `id`),
    UNIQUE INDEX `CampusBlock_blockerId_cooperativeId_blockedId_key`(`blockerId`, `cooperativeId`, `blockedId`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CampusAction` (
    `sequence` BIGINT NOT NULL AUTO_INCREMENT,
    `id` CHAR(36) NOT NULL,
    `cooperativeId` VARCHAR(40) NOT NULL,
    `postId` CHAR(36) NOT NULL,
    `actorId` CHAR(36) NOT NULL,
    `action` VARCHAR(16) NOT NULL,
    `reason` VARCHAR(300) NOT NULL,
    `previous` VARCHAR(12) NOT NULL,
    `outcome` VARCHAR(12) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `CampusAction_id_key`(`id`),
    INDEX `CampusAction_postId_cooperativeId_sequence_idx`(`postId`, `cooperativeId`, `sequence`),
    INDEX `CampusAction_actorId_cooperativeId_idx`(`actorId`, `cooperativeId`),
    INDEX `CampusAction_cooperativeId_sequence_idx`(`cooperativeId`, `sequence`),
    PRIMARY KEY (`sequence`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `CampusPost_id_cooperativeId_key` ON `CampusPost`(`id`, `cooperativeId`);

-- AddForeignKey
ALTER TABLE `CampusReport` ADD CONSTRAINT `CampusReport_postId_cooperativeId_fkey` FOREIGN KEY (`postId`, `cooperativeId`) REFERENCES `CampusPost`(`id`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CampusReport` ADD CONSTRAINT `CampusReport_reporterId_cooperativeId_fkey` FOREIGN KEY (`reporterId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CampusBlock` ADD CONSTRAINT `CampusBlock_blockerId_cooperativeId_fkey` FOREIGN KEY (`blockerId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CampusBlock` ADD CONSTRAINT `CampusBlock_blockedId_cooperativeId_fkey` FOREIGN KEY (`blockedId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CampusAction` ADD CONSTRAINT `CampusAction_postId_cooperativeId_fkey` FOREIGN KEY (`postId`, `cooperativeId`) REFERENCES `CampusPost`(`id`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE `CampusAction` ADD CONSTRAINT `CampusAction_actorId_cooperativeId_fkey` FOREIGN KEY (`actorId`, `cooperativeId`) REFERENCES `Membership`(`accountId`, `cooperativeId`) ON DELETE RESTRICT ON UPDATE RESTRICT;
