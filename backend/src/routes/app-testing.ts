import { Router, Request, Response } from 'express';
import multer from 'multer';
import * as path from 'path';
import * as fs from 'fs';
import {
  discoverApps,
  analyzeApp,
  generateFlows,
  executeFlow,
  runTestSession,
  getSession,
  getAllSessions,
  installApk,
} from '../agents/app-tester';
import { TestType } from '../shared/types';

const router = Router();

// ─── Multer config for APK/XAPK uploads ───
const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const uniqueName = `${Date.now()}-${file.originalname}`;
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 }, // 500 MB max
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.apk' || ext === '.xapk' || ext === '.apkm' || ext === '.apks') {
      cb(null, true);
    } else {
      cb(new Error('Only .apk, .xapk, .apkm, and .apks files are allowed'));
    }
  },
});

// POST /api/apps/upload — upload and install APK/XAPK
router.post('/apps/upload', upload.single('file'), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: { code: 'NO_FILE', message: 'No file uploaded' } });
      return;
    }
    const result = await installApk(req.file.path, req.file.originalname);
    // Cleanup uploaded file after install
    try { fs.unlinkSync(req.file.path); } catch {}
    res.json({ data: result });
  } catch (e: any) {
    // Cleanup on error too
    if (req.file) { try { fs.unlinkSync(req.file.path); } catch {} }
    res.status(500).json({ error: { code: 'INSTALL_FAILED', message: e.message } });
  }
});

// GET /api/apps — list installed apps on emulator
router.get('/apps', async (_req: Request, res: Response) => {
  try {
    const apps = await discoverApps();
    res.json({ data: apps });
  } catch (e: any) {
    res.status(500).json({ error: { code: 'DISCOVER_FAILED', message: e.message } });
  }
});

// POST /api/apps/:packageId/analyze — analyze a specific app
router.post('/apps/:packageId/analyze', async (req: Request, res: Response) => {
  try {
    const info = await analyzeApp(req.params.packageId as string);
    res.json({ data: info });
  } catch (e: any) {
    res.status(500).json({ error: { code: 'ANALYZE_FAILED', message: e.message } });
  }
});

// POST /api/apps/:packageId/generate — generate test flows
router.post('/apps/:packageId/generate', async (req: Request, res: Response) => {
  try {
    const testTypes: TestType[] = req.body.testTypes || ['smoke', 'exploration'];
    const app = await analyzeApp(req.params.packageId as string);
    const flows = await generateFlows(app, testTypes);
    res.json({ data: flows });
  } catch (e: any) {
    res.status(500).json({ error: { code: 'GENERATE_FAILED', message: e.message } });
  }
});

// POST /api/flows/execute — execute a single flow
router.post('/flows/execute', async (req: Request, res: Response) => {
  try {
    const result = await executeFlow(req.body.flow);
    res.json({ data: result });
  } catch (e: any) {
    res.status(500).json({ error: { code: 'EXECUTE_FAILED', message: e.message } });
  }
});

// POST /api/sessions — start a full test session
router.post('/sessions', async (req: Request, res: Response) => {
  try {
    const { packageId, testTypes } = req.body;
    // Run in background, return session ID immediately
    const session = await runTestSession(packageId, testTypes);
    res.json({ data: session });
  } catch (e: any) {
    res.status(500).json({ error: { code: 'SESSION_FAILED', message: e.message } });
  }
});

// GET /api/sessions — list all sessions
router.get('/sessions', (_req: Request, res: Response) => {
  res.json({ data: getAllSessions() });
});

// GET /api/sessions/:id — get session detail
router.get('/sessions/:id', (req: Request, res: Response) => {
  const session = getSession(req.params.id as string);
  if (!session) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Session not found' } });
    return;
  }
  res.json({ data: session });
});

export default router;