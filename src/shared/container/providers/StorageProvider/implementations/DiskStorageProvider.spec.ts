import fs from 'fs';
import os from 'os';
import path from 'path';
import uploadConfig from '@config/upload';
import DiskStorageProvider from './DiskStorageProvider';

const { tempFolder: originalTempFolder, uploadFolder: originalUploadFolder } = uploadConfig;
let tempFolder: string;

describe('DiskStorageProvider', () => {

    beforeEach(async () => {
        tempFolder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'gobarber-disk-'));
        uploadConfig.tempFolder = tempFolder;
        uploadConfig.uploadFolder = tempFolder;
    });

    afterEach(async () => {
        uploadConfig.tempFolder = originalTempFolder;
        uploadConfig.uploadFolder = originalUploadFolder;
        await fs.promises.rm(tempFolder, { recursive: true, force: true });
    });

    it('should remove the temp file', async () => {
        const file = path.join(tempFolder, 'temp.jpg');
        await fs.promises.writeFile(file, 'data');

        await new DiskStorageProvider().discardTempFile('temp.jpg');

        expect(fs.existsSync(file)).toBe(false);
    });

    it('should delete the file once when two requests race for it', async () => {
        const file = path.join(tempFolder, 'avatar.jpg');
        await fs.promises.writeFile(file, 'data');
        const storage = new DiskStorageProvider();

        await expect(Promise.all([storage.deleteFile('avatar.jpg'), storage.deleteFile('avatar.jpg')])).resolves.toBeDefined();

        expect(fs.existsSync(file)).toBe(false);
    });

    it('should not fail when the temp file does not exist', async () => {
        await expect(
            new DiskStorageProvider().discardTempFile('missing.jpg'),
        ).resolves.toBeUndefined();
    });
});
