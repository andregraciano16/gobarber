import path from 'path';
import crypto from 'crypto';
import multer from 'multer';

import AppError from '@shared/error/AppError';

const tempFolder = path.resolve(__dirname, '..', '..', 'tmp');

const allowedMimeTypes: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
};

export default {
    tempFolder,
    uploadFolder: path.resolve(tempFolder, 'uploads'),
    storage: multer.diskStorage({
        destination: tempFolder,
        filename(request, file, callback) {
            // Nome = hash + extensão derivada do mimetype (nunca usa originalname).
            const fileHash = crypto.randomBytes(16).toString('hex');
            const extension = allowedMimeTypes[file.mimetype] || '';
            return callback(null, `${fileHash}${extension}`);
        },
    }),
    limits: {
        fileSize: 2 * 1024 * 1024,
        files: 1,
    },
    fileFilter(
        request: unknown,
        file: Express.Multer.File,
        callback: multer.FileFilterCallback,
    ) {
        if (!allowedMimeTypes[file.mimetype]) {
            return callback(
                new AppError('Invalid file type. Use JPEG, PNG or WebP.') as unknown as Error,
            );
        }
        return callback(null, true);
    },
};
