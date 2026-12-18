import 'reflect-metadata';
import 'dotenv/config';

import '@shared/container';
import 'express-async-errors';
import initializeDataSource from '../typeorm';

import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import { MulterError } from 'multer';

import {errors} from 'celebrate';

import routes from './routes';
import uploadConfig from '../../../config/upload';
import AppError from '../../error/AppError';
import createRateLimiter from './middlewares/rateLimiter';

const app = express();
app.use(cors());
app.use(express.json());
app.use(
    '/files',
    express.static(uploadConfig.uploadFolder, {
        setHeaders: res => {
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Content-Security-Policy', "default-src 'none'");
        },
    }),
);
if (process.env.RATE_LIMIT_ENABLED === 'true') {
    app.use(createRateLimiter());
}
app.use(routes);

app.use(errors());

app.use(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Express só reconhece error handler com 4 parâmetros
    (err: Error, request: Request, response: Response, next: NextFunction) => {
        if (err instanceof AppError) {
            return response.status(err.statusCode).json({
                status: 'error',
                message: err.message,
            });
        }
        if (err instanceof MulterError) {
            const statusCode = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
            return response.status(statusCode).json({
                status: 'error',
                message: err.code === 'LIMIT_FILE_SIZE' ? 'File too large (max 2MB)' : 'Invalid upload',
            });
        }
        console.error(err);
        return response.status(500).json({
            status: 'error',
            message: 'Internal server error',
        });
    },
);

initializeDataSource()
    .then(() => {
        app.listen(3333, () => console.log(' Server started on port 3333!'));
    })
    .catch(err => {
        console.error('Failed to initialize the database connection', err);
        process.exit(1);
    });
