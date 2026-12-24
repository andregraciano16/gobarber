import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

// Ninguém começa como barbeiro, nem quem já tem agendamentos: antes, qualquer um podia recebê-los. Quem promove é o dono.
export class AddIsProviderToUsers1798300000000 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.addColumn(
            'users',
            new TableColumn({
                name: 'is_provider',
                type: 'boolean',
                default: false,
            }),
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.dropColumn('users', 'is_provider');
    }
}
