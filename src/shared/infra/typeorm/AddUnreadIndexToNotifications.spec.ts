import { getMetadataArgsStorage, QueryRunner, TableIndex } from 'typeorm';

import Notification from '../../../modules/notifications/infra/typeorm/entities/Notification';
import { AddUnreadIndexToNotifications1798000000000 as Migration } from './migrations/1798000000000-AddUnreadIndexToNotifications';

// Este spec fica fora de migrations/ porque o data-source carrega todos os .ts daquela pasta.
describe('AddUnreadIndexToNotifications', () => {
    const createIndex = jest.fn<Promise<void>, [string, TableIndex]>();
    const dropIndex = jest.fn<Promise<void>, [string, string]>();
    const queryRunner = { createIndex, dropIndex } as unknown as QueryRunner;

    it('should create the partial index declared by the entity and drop it on revert', async () => {
        await new Migration().up(queryRunner);
        await new Migration().down(queryRunner);

        const [[table, index]] = createIndex.mock.calls;
        expect(table).toBe('notifications');
        expect(index).toMatchObject({
            columnNames: ['recipient_id', 'created_at'],
            where: '"read" = false',
            isUnique: false,
        });
        expect(getMetadataArgsStorage().indices.filter(({ target, name }) => target === Notification && name === index.name)).toEqual([
            expect.objectContaining({ name: index.name, columns: index.columnNames, where: index.where }),
        ]);
        expect(dropIndex.mock.calls).toEqual([['notifications', index.name]]);
    });
});
