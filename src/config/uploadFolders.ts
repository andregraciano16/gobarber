import fs from 'fs';
import path from 'path';

export const tempFolder = path.resolve(__dirname, '..', '..', 'tmp');
// O envio grava em tmp e renomeia para uploads: as duas precisam estar no mesmo disco (ou volume).
export const uploadFolder = path.resolve(tempFolder, 'uploads');

export default function prepareUploadFolders(folders: string[] = [tempFolder, uploadFolder]): void {
    for (const folder of folders) {
        try {
            fs.mkdirSync(folder, { recursive: true });
            fs.accessSync(folder, fs.constants.W_OK | fs.constants.X_OK);
        } catch (err) {
            const { code } = err as NodeJS.ErrnoException;
            throw new Error(`Cannot write to the upload folder ${folder} (${code}): give write permission to the user running the API`);
        }
    }
}
