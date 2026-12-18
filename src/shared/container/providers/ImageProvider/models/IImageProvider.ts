export default interface IImageProvider {

    sanitize(file: string): Promise<void>;

}
