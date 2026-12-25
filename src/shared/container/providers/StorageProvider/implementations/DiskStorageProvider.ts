import fs from 'fs';
import path from 'path';
import uploadConfig from '@config/upload';
import IStorageProvider from '../models/IStorageProvider';

class DiskStorageProvider implements IStorageProvider {

    public async saveFile(file: string): Promise<string> {
        await fs.promises.rename(
            path.resolve(uploadConfig.tempFolder, file),
            path.resolve(uploadConfig.uploadFolder, file),
        );
        return file;
    }

    public async deleteFile (file: string ): Promise<void> {
        // Sem conferir antes se existe: outro pedido poderia apagá-lo no meio.
        await fs.promises.rm(path.resolve(uploadConfig.uploadFolder, file), {
            force: true,
        });
    }

    public async discardTempFile(file: string): Promise<void> {
        await fs.promises.rm(path.resolve(uploadConfig.tempFolder, file), {
            force: true,
        });
    }
}

export default DiskStorageProvider;
