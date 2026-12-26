import express, { Application } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { requestLogger } from './middleware/requestLogger';
import { errorHandler } from './middleware/errorHandler';
import { auditTrail } from './middleware/auditTrail';
import rootRoute from './routes/root.route';
import healthRoute from './routes/health.route';
import dbHealthRoute from './routes/dbHealth.route';
import authRoutes from './routes/authRoutes';
import userRoutes from './routes/userRoutes';
import mediaRoutes from './routes/mediaRoutes';
import portalRoutes from './routes/portalRoutes';
import clubRoutes from './routes/clubRoutes';
import gemRoutes from './routes/gemRoutes';
import rewardRoutes from './routes/rewardRoutes';
import notificationRoutes from './routes/notificationRoutes';
import publicRoutes from './routes/publicRoutes';
import shareLinkRoutes from './routes/shareLinkRoutes';
import projectRoutes from './routes/projectRoutes';

const app: Application = express();

// Behind a load balancer / reverse proxy on every host; needed for correct client IPs and https detection.
app.set('trust proxy', 1);

app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(requestLogger);
// Permanent audit log of every change made in the portal (see services/auditService.ts).
app.use(auditTrail);

app.use('/', rootRoute);
app.use('/health', healthRoute);
app.use('/db-health', dbHealthRoute);
app.use('/auth', authRoutes);
app.use('/users', userRoutes);
app.use('/media', mediaRoutes);
app.use('/portal', portalRoutes);
app.use('/projects', projectRoutes);
app.use('/gems', gemRoutes);
app.use('/rewards', rewardRoutes);
app.use('/notifications', notificationRoutes);
app.use('/public', publicRoutes);
app.use('/v', shareLinkRoutes);
// Mounted at the root: /districts, /clubs. Keep last so it doesn't shadow other routes.
app.use('/', clubRoutes);

// Must be registered last — Express recognizes it as error-handling middleware by its 4-argument signature.
app.use(errorHandler);

export default app;
