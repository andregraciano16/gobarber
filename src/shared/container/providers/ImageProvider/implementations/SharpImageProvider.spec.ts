import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import uploadConfig from '@config/upload';
import AppError from '@shared/error/AppError';
import SharpImageProvider from './SharpImageProvider';

const originalTempFolder = uploadConfig.tempFolder;
let tempFolder: string;
let provider: SharpImageProvider;

const exif = {
    IFD0: { Copyright: 'secret' },
    IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '23/1 32/1 0/1' },
};
const xmp = Buffer.from(
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></x:xmpmeta>',
);

// 40x20: metade esquerda vermelha, metade direita azul.
function twoColors() {
    return sharp({
        create: { width: 40, height: 20, channels: 3, background: { r: 0, g: 0, b: 255 } },
    }).composite([
        {
            input: {
                create: { width: 20, height: 20, channels: 3, background: { r: 255, g: 0, b: 0 } },
            },
            left: 0,
            top: 0,
        },
    ]);
}

async function write(name: string, data: Buffer | string) {
    await fs.promises.writeFile(path.join(tempFolder, name), data);
}

async function read(name: string) {
    return fs.promises.readFile(path.join(tempFolder, name));
}

describe('SharpImageProvider', () => {

    beforeEach(async () => {
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);
        tempFolder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'gobarber-img-'));
        uploadConfig.tempFolder = tempFolder;
        provider = new SharpImageProvider();
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        uploadConfig.tempFolder = originalTempFolder;
        await fs.promises.rm(tempFolder, { recursive: true, force: true });
    });

    it('should strip metadata and apply the EXIF orientation of a JPEG', async () => {

        const input = await twoColors()
            .withExif(exif)
            .withXmp(xmp.toString())
            .withMetadata({ orientation: 6 })
            .jpeg({ quality: 100 })
            .toBuffer();
        await write('photo.jpg', input);

        const before = await sharp(input).metadata();
        expect(before.exif).toBeDefined();
        expect(before.xmp).toBeDefined();
        expect(before.orientation).toBe(6);
        // tag 0x8825 (ponteiro do GPS IFD), little-endian
        expect(before.exif!.includes(Buffer.from([0x25, 0x88]))).toBe(true);

        await provider.sanitize('photo.jpg');

        const outputBuffer = await read('photo.jpg');
        const after = await sharp(outputBuffer).metadata();
        expect(after.format).toBe('jpeg');
        expect(after.exif).toBeUndefined();
        expect(after.xmp).toBeUndefined();
        expect(after.orientation).toBeUndefined();
        expect(after.width).toBe(20);
        expect(after.height).toBe(40);

        // Orientation 6 gira 90 graus horário: o lado esquerdo (vermelho) vai para o topo.
        const { data, info } = await sharp(outputBuffer).raw().toBuffer({ resolveWithObject: true });
        const pixel = (x: number, y: number) => {
            const i = (y * info.width + x) * info.channels;
            return [data[i], data[i + 1], data[i + 2]];
        };
        const top = pixel(10, 2);
        const bottom = pixel(10, 37);
        expect(top[0]).toBeGreaterThan(200);
        expect(top[2]).toBeLessThan(60);
        expect(bottom[2]).toBeGreaterThan(200);
        expect(bottom[0]).toBeLessThan(60);
    });

    it('should keep PNG format and strip its EXIF', async () => {

        const input = await twoColors().withExif(exif).png().toBuffer();
        await write('photo.png', input);
        expect((await sharp(input).metadata()).exif).toBeDefined();

        await provider.sanitize('photo.png');

        const after = await sharp(await read('photo.png')).metadata();
        expect(after.format).toBe('png');
        expect(after.exif).toBeUndefined();
    });

    it('should keep WebP format and strip its EXIF', async () => {

        const input = await twoColors().withExif(exif).webp().toBuffer();
        await write('photo.webp', input);
        expect((await sharp(input).metadata()).exif).toBeDefined();

        await provider.sanitize('photo.webp');

        const after = await sharp(await read('photo.webp')).metadata();
        expect(after.format).toBe('webp');
        expect(after.exif).toBeUndefined();
    });

    it('should reject a text file with image extension', async () => {
        await write('fake.jpg', 'not an image');

        await expect(provider.sanitize('fake.jpg')).rejects.toMatchObject({
            statusCode: 400,
        });
        await expect(provider.sanitize('fake.jpg')).rejects.toBeInstanceOf(AppError);
    });

    it('should reject a truncated JPEG', async () => {
        const full = await twoColors().jpeg().toBuffer();
        await write('cut.jpg', full.subarray(0, Math.floor(full.length / 2)));

        await expect(provider.sanitize('cut.jpg')).rejects.toMatchObject({
            statusCode: 400,
        });
    });

    it('should reject a GIF renamed to .jpg', async () => {
        await write('anim.jpg', await twoColors().gif().toBuffer());

        await expect(provider.sanitize('anim.jpg')).rejects.toMatchObject({
            statusCode: 400,
        });
    });

    it('should reject an SVG renamed to .png', async () => {
        await write(
            'vector.png',
            '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
        );

        await expect(provider.sanitize('vector.png')).rejects.toMatchObject({
            statusCode: 400,
        });
    });

    it('should not convert disk errors into AppError', async () => {
        await expect(provider.sanitize('missing.jpg')).rejects.not.toBeInstanceOf(AppError);
    });

    it('should reject a JPEG declared as PNG', async () => {
        await write('liar.png', await twoColors().jpeg().toBuffer());

        await expect(provider.sanitize('liar.png')).rejects.toMatchObject({
            statusCode: 400,
        });
    });

    it('should convert a PNG declared as JPEG into a JPEG', async () => {
        await write('liar.jpg', await twoColors().png().toBuffer());

        await provider.sanitize('liar.jpg');

        expect((await sharp(await read('liar.jpg')).metadata()).format).toBe('jpeg');
    });

    it('should reject images above the pixel limit', async () => {
        const huge = await sharp({
            create: { width: 8001, height: 8000, channels: 3, background: '#808080' },
        })
            .png({ palette: true, colours: 2 })
            .toBuffer();
        expect(huge.length).toBeLessThan(2 * 1024 * 1024);
        await write('huge.png', huge);

        await expect(provider.sanitize('huge.png')).rejects.toMatchObject({
            statusCode: 400,
        });
    // Gera uma imagem de 64 MP: passa dos 5 s padrão quando a suíte inteira roda junto.
    }, 30000);

    it('should strip XMP from PNG and WebP', async () => {
        const png = await twoColors().withXmp(xmp.toString()).png().toBuffer();
        const webp = await twoColors().withXmp(xmp.toString()).webp().toBuffer();
        await write('x.png', png);
        await write('x.webp', webp);

        await provider.sanitize('x.png');
        await provider.sanitize('x.webp');

        expect((await sharp(await read('x.png')).metadata()).xmp).toBeUndefined();
        expect((await sharp(await read('x.webp')).metadata()).xmp).toBeUndefined();
    });

    describe('queue', () => {

        // readFile controlado: cada chamada fica presa até ser liberada.
        function gateReadFile() {
            const real = fs.promises.readFile;
            const gates: Array<() => void> = [];
            const spy = jest
                .spyOn(fs.promises, 'readFile')
                .mockImplementation(((...args: Parameters<typeof real>) =>
                    new Promise((resolve, reject) => {
                        gates.push(() => {
                            real(...args).then(resolve, reject);
                        });
                    })) as typeof real);
            return { spy, gates };
        }

        async function until(condition: () => boolean) {
            while (!condition()) {
                await new Promise(resolve => setImmediate(resolve));
            }
        }

        it('should process one image at a time and continue after a failure', async () => {
            await write('bad.jpg', 'not an image');
            await write('ok1.jpg', await twoColors().jpeg().toBuffer());
            await write('ok2.jpg', await twoColors().jpeg().toBuffer());
            const { spy, gates } = gateReadFile();

            const results = Promise.allSettled([
                provider.sanitize('bad.jpg'),
                provider.sanitize('ok1.jpg'),
                provider.sanitize('ok2.jpg'),
            ]);

            await until(() => spy.mock.calls.length === 1);
            await new Promise(resolve => setImmediate(resolve));
            expect(spy.mock.calls.length).toBe(1);

            gates[0]();
            await until(() => spy.mock.calls.length === 2);
            expect(spy.mock.calls.length).toBe(2);

            gates[1]();
            await until(() => spy.mock.calls.length === 3);
            gates[2]();

            const [bad, ok1, ok2] = await results;
            expect(bad.status).toBe('rejected');
            expect(ok1.status).toBe('fulfilled');
            expect(ok2.status).toBe('fulfilled');
        });

        it('should reject the 11th pending call with 503 and accept again afterwards', async () => {
            await write('ok.jpg', await twoColors().jpeg().toBuffer());
            const { spy, gates } = gateReadFile();

            const accepted = Array.from({ length: 10 }, () => provider.sanitize('ok.jpg'));

            await expect(provider.sanitize('ok.jpg')).rejects.toMatchObject({
                statusCode: 503,
            });
            expect(spy.mock.calls.length).toBeLessThanOrEqual(1);

            for (let i = 0; i < 10; i += 1) {
                await until(() => gates.length > i);
                gates[i]();
            }
            await Promise.all(accepted);

            spy.mockRestore();
            await expect(provider.sanitize('ok.jpg')).resolves.toBeUndefined();
        });
    });
});
