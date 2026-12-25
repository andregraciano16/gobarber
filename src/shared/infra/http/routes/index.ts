import { Router } from 'express';
import appointmentsRouter from '@modules/appointments/infra/http/routes/appointments.routes';
import closedDaysRouter from '@modules/appointments/infra/http/routes/closedDays.routes';
import usersRouter from '@modules/users/infra/http/routes/users.routes';
import sessionsRouter from '@modules/users/infra/http/routes/sessions.routes';
import passwordRouter from '@modules/users/infra/http/routes/password.routes';
import profileRouter from '@modules/users/infra/http/routes/profile.routes';
import providersRouter from '@modules/appointments/infra/http/routes/providers.routes';
import notificationsRouter from '@modules/notifications/infra/http/routes/notifications.routes';

const routes = Router();

const mounts = {
    '/appointments': appointmentsRouter,
    '/closed-days': closedDaysRouter,
    '/users': usersRouter,
    '/sessions': sessionsRouter,
    '/password': passwordRouter,
    '/profile': profileRouter,
    '/providers': providersRouter,
    '/notifications': notificationsRouter,
};

for (const [path, router] of Object.entries(mounts)) {
    routes.use(path, router);
}

// Modelo da rota (ex.: /appointments/:id/cancel), para o log não precisar da URL recebida. Procura pelo caminho,
// e não pelo req.route: a autenticação do router recusa antes de a rota ser escolhida.
export function findRouteTemplate(method: string, url: string): string | undefined {
    const [pathname] = url.split('?');
    const verb = method === 'HEAD' ? 'get' : method.toLowerCase();

    for (const [path, router] of Object.entries(mounts)) {
        const rest = pathname.slice(path.length) || '/';
        if (pathname.slice(0, path.length).toLowerCase() !== path || !rest.startsWith('/')) {
            continue;
        }
        for (const layer of router.stack as unknown as { regexp: RegExp; route?: { path: string; methods: Record<string, boolean> } }[]) {
            if (layer.route?.methods[verb] && layer.regexp.test(rest)) {
                return layer.route.path === '/' ? path : `${path}${layer.route.path}`;
            }
        }
    }
    return undefined;
}

export default routes;
