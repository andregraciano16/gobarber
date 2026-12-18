export default interface IStorageProvider {

    saveFile(file: string): Promise<string>;
    deleteFile(file: string): Promise<void>;
    discardTempFile(file: string): Promise<void>;

}
