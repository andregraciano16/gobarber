import FakeStorageProvider from '@shared/container/providers/StorageProvider/fakes/FakeSotrageProvider';
import FakeImageProvider from '@shared/container/providers/ImageProvider/fakes/FakeImageProvider';
import FakeCacheProvider from '@shared/container/providers/CacheProvider/fakes/FakeRedisCacheProvider';
import AppError from '@shared/error/AppError';
import providerAppointmentsCacheKey from '@modules/appointments/utils/providerAppointmentsCacheKey';
import FakeUserRepository from '../repositories/fakes/FakeUsersRepository';
import UpdateUserAvatarService from './UpdateUserServiceAvatar';

let fakeUserRepository: FakeUserRepository;
let fakeStorageProvider: FakeStorageProvider;
let fakeImageProvider: FakeImageProvider;
let fakeCacheProvider: FakeCacheProvider;
let updateUser: UpdateUserAvatarService;

describe('UpdateUserAvatar', () => {

    beforeEach(() => {
        fakeUserRepository = new FakeUserRepository();
        fakeStorageProvider = new FakeStorageProvider();

        fakeImageProvider = new FakeImageProvider();
        fakeCacheProvider = new FakeCacheProvider();

        updateUser = new UpdateUserAvatarService(
            fakeUserRepository,
            fakeStorageProvider,
            fakeImageProvider,
            fakeCacheProvider,
        );
    });

    it('should clear the cached lists that show the avatar', async () => {
        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'johndoe@exemple.com',
            password: '123456',
        });
        const agendaKey = providerAppointmentsCacheKey('someone', { year: 2020, month: 5, day: 20 });
        await fakeCacheProvider.save('providers-list:public:someone', []);
        await fakeCacheProvider.save(agendaKey, []);

        await updateUser.execute({ userId: user.id, avatarFilename: 'avatar.jpg' });

        expect(await fakeCacheProvider.recover('providers-list:public:someone')).toBeNull();
        expect(await fakeCacheProvider.recover(agendaKey)).toBeNull();
    });

    it('should be able to create new user', async () => {

        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        await updateUser.execute({
            userId: user.id,
            avatarFilename: 'avatar.jpg',
        });

        expect(user.avatar).toBe('avatar.jpg');

    });

    it('should be able to update avatar from non existing user', async () => {

        await expect(
            updateUser.execute({
                userId: 'non-existing-user',
                avatarFilename: 'avatar.jpg',
            })
        ).rejects.toBeInstanceOf(AppError);
    });

    it('should delete old avatar when updating new one', async () => {

        const deleteFile = jest.spyOn(fakeStorageProvider, 'deleteFile');

        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        await updateUser.execute({
            userId: user.id,
            avatarFilename: 'avatar.jpg',
        });


        await updateUser.execute({
            userId: user.id,
            avatarFilename: 'avatar1.jpg',
        });

        expect(deleteFile).toHaveBeenCalledWith('avatar.jpg');
        expect(user.avatar).toBe('avatar1.jpg');

    });


    it('should sanitize the image before saving the file', async () => {

        const calls: string[] = [];
        jest.spyOn(fakeImageProvider, 'sanitize').mockImplementation(async () => {
            calls.push('sanitize');
        });
        jest.spyOn(fakeStorageProvider, 'saveFile').mockImplementation(async file => {
            calls.push('saveFile');
            return file;
        });

        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        await updateUser.execute({ userId: user.id, avatarFilename: 'avatar.jpg' });

        expect(calls).toEqual(['sanitize', 'saveFile']);
    });

    it('should discard the temp file and keep the old avatar when the image is invalid', async () => {

        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        await updateUser.execute({ userId: user.id, avatarFilename: 'avatar.jpg' });

        jest.spyOn(fakeImageProvider, 'sanitize').mockRejectedValueOnce(
            new AppError('Invalid image file'),
        );
        const deleteFile = jest.spyOn(fakeStorageProvider, 'deleteFile');
        const saveFile = jest.spyOn(fakeStorageProvider, 'saveFile');
        const discardTempFile = jest.spyOn(fakeStorageProvider, 'discardTempFile');
        saveFile.mockClear();

        await expect(
            updateUser.execute({ userId: user.id, avatarFilename: 'bad.jpg' }),
        ).rejects.toBeInstanceOf(AppError);

        expect(discardTempFile).toHaveBeenCalledWith('bad.jpg');
        expect(deleteFile).not.toHaveBeenCalled();
        expect(saveFile).not.toHaveBeenCalled();
        expect(user.avatar).toBe('avatar.jpg');
    });

    it('should discard the temp file when the user does not exist', async () => {

        const discardTempFile = jest.spyOn(fakeStorageProvider, 'discardTempFile');

        await expect(
            updateUser.execute({ userId: 'non-existing-user', avatarFilename: 'avatar.jpg' }),
        ).rejects.toBeInstanceOf(AppError);

        expect(discardTempFile).toHaveBeenCalledWith('avatar.jpg');
    });

    it('should rethrow the original error even if discarding the temp file fails', async () => {

        const original = new AppError('Invalid image file');
        jest.spyOn(fakeImageProvider, 'sanitize').mockRejectedValueOnce(original);
        jest.spyOn(fakeStorageProvider, 'discardTempFile').mockRejectedValueOnce(
            new Error('disk error'),
        );

        const user = await fakeUserRepository.create({
            name: 'John Doe',
            email: 'Johndoe@exemple.com',
            password: '123456',
        });

        await expect(
            updateUser.execute({ userId: user.id, avatarFilename: 'bad.jpg' }),
        ).rejects.toBe(original);
    });

})
