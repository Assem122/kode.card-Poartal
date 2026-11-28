/**
 * ADMIN ROUTES — mounted at /api/admin. Every route needs a signed-in ADMIN.
 *
 *   GET/PATCH  /settings                       portal settings (recipients, reminders, switches)
 *   GET/PUT    /level-colors                   card colour per staff level
 *   GET/POST   /users          PATCH /users/:id           accounts
 *   GET/POST   /job-titles     PATCH /job-titles/:id      job titles per department
 *   GET/POST   /departments    PATCH /departments/:id     departments
 *   GET        /dashboard                      queues and email health
 *   POST       /notifications/:id/retry        resend one failed email
 *   POST       /notifications/retry-failed     resend every failed email
 *   GET        /activity                       recent activity feed
 */
import { Router } from 'express';
import { Role } from '../../generated/prisma/client.js';
import { requireAuth, requireRoles } from '../../common/middleware/auth.middleware.js';
import { adminController as c } from './admin.controller.js';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRoles(Role.ADMIN));

adminRouter.get('/settings', c.getSettings);
adminRouter.patch('/settings', c.updateSettings);
adminRouter.get('/level-colors', c.levelColors);
adminRouter.put('/level-colors', c.updateLevelColors);

adminRouter.get('/users', c.listUsers);
adminRouter.post('/users', c.createUser);
adminRouter.patch('/users/:id', c.updateUser);

adminRouter.get('/job-titles', c.listJobTitles);
adminRouter.post('/job-titles', c.createJobTitle);
adminRouter.patch('/job-titles/:id', c.updateJobTitle);

adminRouter.get('/departments', c.listDepartments);
adminRouter.post('/departments', c.createDepartment);
adminRouter.patch('/departments/:id', c.updateDepartment);

adminRouter.get('/dashboard', c.dashboard);
adminRouter.post('/notifications/retry-failed', c.retryAllFailed);
adminRouter.post('/notifications/:id/retry', c.retryNotification);
adminRouter.get('/activity', c.activity);
