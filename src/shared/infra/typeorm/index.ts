import AppDataSource from './data-source';

export default async function initializeDataSource(): Promise<void> {
    if (!AppDataSource.isInitialized) {
        await AppDataSource.initialize();
    }
}

export async function closeDataSource(): Promise<void> {
    if (AppDataSource.isInitialized) {
        await AppDataSource.destroy();
    }
}
