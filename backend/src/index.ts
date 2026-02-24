import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import appTestingRoutes from './routes/app-testing';
import emulatorRoutes from './routes/emulator';

const app = express();
const PORT = Number(process.env.PORT) || 3002;

app.use(cors());
app.use(express.json({ limit: '50mb' }));

// Increase default timeout for large file uploads + install operations
app.use((req, res, next) => {
  // 5 minutes for upload routes, 2 minutes for others
  if (req.path.includes('/apps/upload')) {
    req.setTimeout(300000); // 5 min
    res.setTimeout(300000);
  } else {
    req.setTimeout(120000); // 2 min
    res.setTimeout(120000);
  }
  next();
});

// Health check
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'qa-apps-backend' }));

// API routes
app.use('/api', appTestingRoutes);
app.use('/api/emulator', emulatorRoutes);

app.listen(PORT, () => {
  console.log(`QA-APPs backend listening on http://localhost:${PORT}`);
});