import { MigrationInterface, QueryRunner, TableIndex } from 'typeorm';

export class AddUnreadIndexToNotifications1798000000000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        // Parcial: só os não lidos são consultados, e eles são poucos perto do total.
        await queryRunner.createIndex(
            'notifications',
            new TableIndex({
                name: 'NotificationUnreadByRecipient',
                columnNames: ['recipient_id', 'created_at'],
                where: '"read" = false',
            }),
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.dropIndex('notifications', 'NotificationUnreadByRecipient');
    }
}
