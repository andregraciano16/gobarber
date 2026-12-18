import fs from 'fs';
import os from 'os';
import path from 'path';
import uploadConfig from '@config/upload';
import DiskStorageProvider from './DiskStorageProvider';

const originalTempFolder = uploadConfig.tempFolder;
let tempFolder: string;

describe('DiskStorageProvider', () => {

    beforeEach(async () => {
        tempFolder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'gobarber-disk-'));
        uploadConfig.tempFolder = tempFolder;
    });

    afterEach(async () => {
        uploadConfig.tempFolder = originalTempFolder;
        await fs.promises.rm(tempFolder, { recursive: true, force: true });
    });

    it('should remove the temp file', async () => {
        const file = path.join(tempFolder, 'temp.jpg');
        await fs.promises.writeFile(file, 'data');

        await new DiskStorageProvider().discardTempFile('temp.jpg');

        expect(fs.existsSync(file)).toBe(false);
    });

    it('should not fail when the temp file does not exist', async () => {
        await expect(
            new DiskStorageProvider().discardTempFile('missing.jpg'),
        ).resolves.toBeUndefined();
    });
});
