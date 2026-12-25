import { runInBackground, waitForBackgroundTasks } from './backgroundTasks';

const nextTurn = () => new Promise(resolve => setImmediate(resolve));

describe('backgroundTasks', () => {
    it('should wait for every task, including one started by another', async () => {
        const finish: (() => void)[] = [];
        const pending = () => new Promise<void>(resolve => { finish.push(resolve); });
        const done = jest.fn();

        runInBackground(pending().then(() => runInBackground(pending())));
        waitForBackgroundTasks().then(done);

        finish[0]();
        await nextTurn();
        expect(done).not.toHaveBeenCalled();

        finish[1]();
        await nextTurn();
        expect(done).toHaveBeenCalled();
    });

    it('should not wait when nothing is running', async () => {
        await expect(waitForBackgroundTasks()).resolves.toBeUndefined();
    });
});
