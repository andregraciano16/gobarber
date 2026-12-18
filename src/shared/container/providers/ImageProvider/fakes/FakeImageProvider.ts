import IImageProvider from '../models/IImageProvider';

class FakeImageProvider implements IImageProvider {

    public async sanitize(): Promise<void> {
        // no-op: nothing to sanitize in memory
    }
}

export default FakeImageProvider;
