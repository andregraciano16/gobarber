import IStorageProvider from '@shared/container/providers/StorageProvider/models/IStorageProvider';

// Nunca lança: o banco já não aponta para o arquivo. Fica no log o nome, para apagá-lo à mão.
export default async function deleteAvatarFile(storageProvider: IStorageProvider, filename: string): Promise<void> {
    try {
        await storageProvider.deleteFile(filename);
    } catch (err) {
        console.error('Failed to delete the avatar file:', filename, Object(err).code);
    }
}
