import { Router, Request, Response } from 'express';
import { execSync } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';

const router = Router();

const ANDROID_HOME = process.env.ANDROID_HOME || '/Users/lopezvictor/Library/Android/sdk';
const ADB = path.join(ANDROID_HOME, 'platform-tools', 'adb');

function adb(cmd: string, timeout = 15000): string {
  try {
    return execSync(`${ADB} ${cmd}`, { encoding: 'utf-8', timeout }).trim();
  } catch (e: any) {
    return e.stdout?.toString() || e.message;
  }
}

function adbBuffer(cmd: string, timeout = 15000): Buffer {
  return execSync(`${ADB} ${cmd}`, { timeout, maxBuffer: 20 * 1024 * 1024 });
}

// GET /api/emulator/status — check emulator connection
router.get('/status', (_req: Request, res: Response) => {
  try {
    const devices = adb('devices');
    const lines = devices.split('\n').filter((l) => l.includes('\tdevice'));
    const connected = lines.length > 0;
    const deviceName = connected ? lines[0].split('\t')[0] : null;

    // Get screen resolution if connected
    let width = 0;
    let height = 0;
    if (connected) {
      try {
        const sizeOutput = adb('shell wm size');
        const match = sizeOutput.match(/(\d+)x(\d+)/);
        if (match) {
          width = parseInt(match[1], 10);
          height = parseInt(match[2], 10);
        }
      } catch {}
    }

    res.json({
      data: { connected, deviceName, width, height },
    });
  } catch (e: any) {
    res.json({ data: { connected: false, error: e.message } });
  }
});

// GET /api/emulator/screenshot — capture and return PNG screenshot
router.get('/screenshot', (_req: Request, res: Response) => {
  try {
    const png = adbBuffer('exec-out screencap -p');
    res.set('Content-Type', 'image/png');
    res.set('Cache-Control', 'no-cache, no-store');
    res.send(png);
  } catch (e: any) {
    res.status(500).json({ error: { code: 'SCREENSHOT_FAILED', message: e.message } });
  }
});

// POST /api/emulator/tap — tap at x, y
router.post('/tap', (req: Request, res: Response) => {
  try {
    const { x, y } = req.body;
    if (x == null || y == null) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'x and y are required' } });
      return;
    }
    const output = adb(`shell input tap ${Math.round(x)} ${Math.round(y)}`);
    res.json({ data: { success: true, output } });
  } catch (e: any) {
    res.status(500).json({ error: { code: 'TAP_FAILED', message: e.message } });
  }
});

// POST /api/emulator/swipe — swipe from (x1,y1) to (x2,y2)
router.post('/swipe', (req: Request, res: Response) => {
  try {
    const { x1, y1, x2, y2, duration = 300 } = req.body;
    if (x1 == null || y1 == null || x2 == null || y2 == null) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'x1, y1, x2, y2 are required' } });
      return;
    }
    const output = adb(
      `shell input swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${duration}`
    );
    res.json({ data: { success: true, output } });
  } catch (e: any) {
    res.status(500).json({ error: { code: 'SWIPE_FAILED', message: e.message } });
  }
});

// POST /api/emulator/type — type text
router.post('/type', (req: Request, res: Response) => {
  try {
    const { text } = req.body;
    if (!text) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'text is required' } });
      return;
    }
    // Escape special characters for adb shell input text
    const escaped = text.replace(/ /g, '%s').replace(/&/g, '\\&').replace(/</g, '\\<').replace(/>/g, '\\>').replace(/'/g, "\\'");
    const output = adb(`shell input text "${escaped}"`);
    res.json({ data: { success: true, output } });
  } catch (e: any) {
    res.status(500).json({ error: { code: 'TYPE_FAILED', message: e.message } });
  }
});

// POST /api/emulator/key — send key event
router.post('/key', (req: Request, res: Response) => {
  try {
    const { keycode } = req.body;
    if (!keycode) {
      res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'keycode is required' } });
      return;
    }
    // Common keycodes: KEYCODE_BACK (4), KEYCODE_HOME (3), KEYCODE_ENTER (66), KEYCODE_DEL (67)
    const output = adb(`shell input keyevent ${keycode}`);
    res.json({ data: { success: true, output } });
  } catch (e: any) {
    res.status(500).json({ error: { code: 'KEY_FAILED', message: e.message } });
  }
});

export default router;