import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import uploadConfig from '@config/upload';
import AppError from '@shared/error/AppError';
import IImageProvider from '../models/IImageProvider';

// Só os decodificadores permitidos no upload (JPEG, PNG, WebP) ficam ativos;
// o bloqueio é global ao processo e evita GIF, TIFF, SVG etc.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({
    operation: ['VipsForeignLoadJpeg', 'VipsForeignLoadPng', 'VipsForeignLoadWebp'],
});

const MAX_INPUT_PIXELS = 64_000_000;

const formatByExtension: Record<string, 'jpeg' | 'png' | 'webp'> = {
    '.jpg': 'jpeg',
    '.png': 'png',
    '.webp': 'webp',
};

// Uma sanitização por vez no processo (cada decodificação pode usar ~1 GB e
// ocupa uma thread do libuv). Fila FIFO simples, com limite de pendentes.
const MAX_PENDING = 10;
let pending = 0;
let tail: Promise<void> = Promise.resolve();

class SharpImageProvider implements IImageProvider {

    public async sanitize(file: string): Promise<void> {
        if (pending >= MAX_PENDING) {
            throw new AppError(
                'Too many images being processed, try again later',
                503,
            );
        }

        pending += 1;

        const previous = tail;
        let release: () => void = () => undefined;
        tail = new Promise<void>(resolve => {
            release = resolve;
        });

        try {
            await previous;
            await this.process(file);
        } finally {
            pending -= 1;
            release();
        }
    }

    private async process(file: string): Promise<void> {
        const filePath = path.resolve(uploadConfig.tempFolder, file);
        const format = formatByExtension[path.extname(file).toLowerCase()];

        if (!format) {
            throw new AppError('Invalid image file');
        }

        const input = await fs.promises.readFile(filePath);

        let output: Buffer;

        try {
            const options = {
                failOn: 'error' as const,
                limitInputPixels: MAX_INPUT_PIXELS,
            };

            const metadata = await sharp(input, options).metadata();

            // Recodificar JPEG/WebP como PNG pode multiplicar o tamanho em disco.
            if (format === 'png' && metadata.format !== 'png') {
                throw new AppError('Invalid image file');
            }

            // Sem withMetadata/keepExif: EXIF, GPS e XMP são descartados.
            output = await sharp(input, options)
                .autoOrient()
                .toFormat(format, format === 'png' ? {} : { quality: 90 })
                .toBuffer();
        } catch (error) {
            if (!(error instanceof AppError)) {
                console.warn(
                    'Image sanitize failed:',
                    error instanceof Error ? error.message : error,
                );
            }

            throw new AppError('Invalid image file');
        }

        await fs.promises.writeFile(filePath, output);
    }
}

export default SharpImageProvider;
