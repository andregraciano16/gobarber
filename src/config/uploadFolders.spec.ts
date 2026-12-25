import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import prepareUploadFolders from './uploadFolders';

describe('prepareUploadFolders', () => {
    let root: string;

    beforeEach(() => {
        root = mkdtempSync(path.join(tmpdir(), 'uploads-spec-'));
    });

    afterEach(() => {
        rmSync(root, { recursive: true, force: true });
    });

    it('should create the missing folders, also when called again', () => {
        const folders = [path.join(root, 'tmp'), path.join(root, 'tmp', 'uploads')];

        prepareUploadFolders(folders);
        prepareUploadFolders(folders);

        expect(folders.every(folder => existsSync(folder))).toBe(true);
    });

    it('should name the folder that cannot be used', () => {
        const file = path.join(root, 'file');
        writeFileSync(file, '');

        expect(() => prepareUploadFolders([path.join(file, 'uploads')])).toThrow(
            `Cannot write to the upload folder ${path.join(file, 'uploads')}`,
        );
    });
});
