import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { createReadStream } from 'fs';
import { v4 as uuid } from 'uuid';
import { askClaudeJSON } from './llm';
import {
  AppInfo,
  GeneratedFlow,
  FlowExecutionResult,
  TestSession,
  TestSummary,
  TestType,
} from '../shared/types';

const ANDROID_HOME = process.env.ANDROID_HOME || '/Users/lopezvictor/Library/Android/sdk';
const ADB = path.join(ANDROID_HOME, 'platform-tools', 'adb');
const FLOWS_DIR = path.resolve(__dirname, '../../generated-flows');
const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');

// ─── In-memory session store ───
const sessions = new Map<string, TestSession>();
export function getSession(id: string) { return sessions.get(id); }
export function getAllSessions() { return Array.from(sessions.values()); }

// ─── Helpers ───
function adb(cmd: string): string {
  try {
    return execSync(`${ADB} ${cmd}`, { encoding: 'utf-8', timeout: 30000 }).trim();
  } catch (e: any) {
    return e.stdout?.toString() || e.message;
  }
}

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// ─── 0. Install APK/XAPK onto emulator ───
// We copy files to /tmp to avoid path-with-spaces issues (e.g. OneDrive, iCloud)
const TMP_INSTALL_DIR = '/tmp/qa-apk-install';

// Longer timeout for install operations (large APKs can take a while)
const INSTALL_TIMEOUT = 120000; // 2 minutes

function copyToTmp(src: string, destName: string): string {
  ensureDir(TMP_INSTALL_DIR);
  const dest = path.join(TMP_INSTALL_DIR, destName.replace(/\s+/g, '_'));
  fs.copyFileSync(src, dest);
  return dest;
}

/** Run an adb command specifically for install operations (longer timeout, throws on failure) */
function adbInstall(cmd: string): string {
  try {
    return execSync(`${ADB} ${cmd}`, { encoding: 'utf-8', timeout: INSTALL_TIMEOUT }).trim();
  } catch (e: any) {
    const output = (e.stdout?.toString() || '') + (e.stderr?.toString() || '') + (e.message || '');
    throw new Error(output.trim());
  }
}

/** Check ABI compatibility between XAPK splits and the connected device */
function checkAbiCompatibility(apkFiles: string[]): { compatible: boolean; deviceAbis: string[]; xapkAbis: string[]; message: string } {
  const deviceAbis = getDeviceAbiList();
  const xapkAbiApks = apkFiles.filter(f => isAbiConfigApk(f));

  if (xapkAbiApks.length === 0) {
    return { compatible: true, deviceAbis, xapkAbis: [], message: 'No ABI-specific splits found (universal)' };
  }

  const xapkAbis = xapkAbiApks.map(f => {
    const base = path.basename(f, '.apk').toLowerCase();
    return base.startsWith('config.') ? base.substring(7) : base;
  });

  // Check if device supports any of the ABIs in the XAPK
  const hasMatch = xapkAbis.some(xapkAbi =>
    deviceAbis.some(deviceAbi => deviceAbi === xapkAbi)
  );

  // Also check 32-bit compatibility: arm64 devices MAY support armeabi_v7a
  // Check if device has 32-bit support via ro.product.cpu.abilist32
  let has32bitSupport = false;
  if (!hasMatch) {
    try {
      const abi32 = execSync(`${ADB} shell getprop ro.product.cpu.abilist32`, { encoding: 'utf-8', timeout: 10000 }).trim();
      if (abi32) {
        const abi32List = abi32.split(',').map(a => a.trim().replace(/-/g, '_')).filter(Boolean);
        has32bitSupport = xapkAbis.some(xapkAbi => abi32List.includes(xapkAbi));
      }
    } catch {}
  }

  if (hasMatch || has32bitSupport) {
    return { compatible: true, deviceAbis, xapkAbis, message: 'ABI compatible' };
  }

  const deviceAbiStr = deviceAbis.map(a => a.replace(/_/g, '-')).join(', ') || 'unknown';
  const xapkAbiStr = xapkAbis.map(a => a.replace(/_/g, '-')).join(', ');
  return {
    compatible: false,
    deviceAbis,
    xapkAbis,
    message: `ABI incompatibility: This XAPK contains native libraries for [${xapkAbiStr}] but your device/emulator only supports [${deviceAbiStr}]. ` +
      `Please download the ${deviceAbiStr} or universal version of the app, or use an emulator image that includes 32-bit ABI support.`,
  };
}

export async function installApk(filePath: string, originalName: string): Promise<{ packageId: string; output: string }> {
  ensureDir(UPLOADS_DIR);
  const ext = path.extname(originalName).toLowerCase();

  if (ext === '.apk') {
    // Copy to /tmp to avoid path issues
    const safePath = copyToTmp(filePath, path.basename(filePath));
    try {
      const output = adbInstall(`install -r "${safePath}"`);
      const packageId = extractPackageId(safePath) || guessPackageFromFilename(originalName);
      return { packageId, output };
    } catch (e: any) {
      throw new Error(`APK installation failed: ${e.message}`);
    }
  }

  if (ext === '.xapk' || ext === '.apkm' || ext === '.apks') {
    // Copy XAPK/APKM/APKS to /tmp first, then extract there
    const safeXapk = copyToTmp(filePath, path.basename(filePath));
    const extractDir = path.join(TMP_INSTALL_DIR, `xapk_${Date.now()}`);
    ensureDir(extractDir);

    // Extract using unzip
    try {
      execSync(`unzip -o "${safeXapk}" -d "${extractDir}"`, { encoding: 'utf-8', timeout: 120000 });
    } catch (e: any) {
      throw new Error(`Failed to extract XAPK: ${e.message}`);
    }

    // Try to read manifest.json for package name
    let packageId = '';
    const manifestPath = path.join(extractDir, 'manifest.json');
    if (fs.existsSync(manifestPath)) {
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
        packageId = manifest.package_name || manifest.packageName || '';
      } catch {}
    }

    // Find all .apk files inside
    const allApkFiles = findApkFiles(extractDir);
    if (allApkFiles.length === 0) {
      throw new Error('No APK files found inside XAPK archive');
    }

    // Check ABI compatibility BEFORE attempting install
    const abiCheck = checkAbiCompatibility(allApkFiles);
    console.log(`[XAPK] ABI check: ${abiCheck.message}`);
    if (!abiCheck.compatible) {
      // Cleanup before throwing
      try { execSync(`rm -rf "${extractDir}" "${safeXapk}"`); } catch {}
      throw new Error(abiCheck.message);
    }

    // Filter APKs for the device (remove incompatible ABI splits)
    const apkFiles = allApkFiles.length > 1 ? filterApksForDevice(allApkFiles) : allApkFiles;
    console.log(`[XAPK] Installing ${apkFiles.length} of ${allApkFiles.length} APK files`);
    console.log(`[XAPK] APK files: ${apkFiles.map(f => path.basename(f)).join(', ')}`);

    let output = '';
    let installError: Error | null = null;

    if (apkFiles.length === 1) {
      // Single APK inside XAPK
      try {
        output = adbInstall(`install -r "${apkFiles[0]}"`);
      } catch (e: any) {
        installError = e;
      }
    } else {
      // Multiple APKs (split APK) — try multiple strategies

      // Strategy 1: install-multiple with filtered APKs
      try {
        const apkArgs = apkFiles.map(f => `"${f}"`).join(' ');
        console.log('[XAPK] Strategy 1: install-multiple with filtered APKs');
        output = adbInstall(`install-multiple -r ${apkArgs}`);
      } catch (e: any) {
        console.log(`[XAPK] Strategy 1 failed: ${e.message.substring(0, 200)}`);

        // Strategy 2: If MISSING_SPLIT, try with ALL APKs (including ABI)
        if (e.message.includes('MISSING_SPLIT')) {
          try {
            const allApkArgs = allApkFiles.filter(f => f.endsWith('.apk')).map(f => `"${f}"`).join(' ');
            console.log('[XAPK] Strategy 2: install-multiple with ALL APKs');
            output = adbInstall(`install-multiple -r ${allApkArgs}`);
          } catch (e2: any) {
            console.log(`[XAPK] Strategy 2 failed: ${e2.message.substring(0, 200)}`);

            // Strategy 3: Session-based install (push to device first, then install)
            try {
              console.log('[XAPK] Strategy 3: Session-based pm install');
              output = await sessionBasedInstall(allApkFiles.filter(f => f.endsWith('.apk')));
            } catch (e3: any) {
              console.log(`[XAPK] Strategy 3 failed: ${e3.message.substring(0, 200)}`);
              // All strategies failed — compose a helpful error
              installError = composeInstallError(e.message, e2.message, e3.message, abiCheck);
            }
          }
        } else {
          // Strategy 2b: session-based for non-MISSING_SPLIT errors
          try {
            console.log('[XAPK] Strategy 2b: Session-based pm install');
            output = await sessionBasedInstall(apkFiles);
          } catch (e2: any) {
            console.log(`[XAPK] Strategy 2b failed: ${e2.message.substring(0, 200)}`);
            installError = composeInstallError(e.message, e2.message, '', abiCheck);
          }
        }
      }
    }

    if (!packageId) {
      packageId = guessPackageFromFilename(originalName);
    }

    // Cleanup
    try { execSync(`rm -rf "${extractDir}" "${safeXapk}"`); } catch {}

    if (installError) {
      throw installError;
    }

    // Check if the output indicates failure even without throwing
    if (output.includes('Failure [')) {
      const failMatch = output.match(/Failure \[([^\]]+)\]/);
      const failCode = failMatch ? failMatch[1] : output;
      throw new Error(`Installation failed: ${failCode}`);
    }

    return { packageId, output };
  }

  throw new Error(`Unsupported file format: ${ext}. Only .apk, .xapk, .apkm and .apks are supported.`);
}

/** Session-based install: push APKs to device and install via pm */
async function sessionBasedInstall(apkFiles: string[]): Promise<string> {
  // Create session
  const createOut = execSync(`${ADB} shell pm install-create -r`, { encoding: 'utf-8', timeout: 30000 }).trim();
  const sessionMatch = createOut.match(/\[(\d+)\]/);
  if (!sessionMatch) {
    throw new Error(`Failed to create install session: ${createOut}`);
  }
  const sessionId = sessionMatch[1];
  console.log(`[XAPK] Created install session: ${sessionId}`);

  try {
    // Write each APK to the session
    for (let i = 0; i < apkFiles.length; i++) {
      const apk = apkFiles[i];
      const size = fs.statSync(apk).size;
      const remotePath = `/data/local/tmp/split_${i}.apk`;

      // Push file to device
      execSync(`${ADB} push "${apk}" "${remotePath}"`, { encoding: 'utf-8', timeout: INSTALL_TIMEOUT });

      // Write to session
      const writeOut = execSync(
        `${ADB} shell pm install-write -S ${size} ${sessionId} split_${i} "${remotePath}"`,
        { encoding: 'utf-8', timeout: 30000 }
      ).trim();

      if (!writeOut.includes('Success')) {
        throw new Error(`Failed to write split ${i} to session: ${writeOut}`);
      }
    }

    // Commit session
    const commitOut = execSync(`${ADB} shell pm install-commit ${sessionId}`, { encoding: 'utf-8', timeout: 30000 }).trim();
    console.log(`[XAPK] Session commit result: ${commitOut}`);

    if (commitOut.includes('Failure')) {
      throw new Error(commitOut);
    }

    return commitOut;
  } catch (e: any) {
    // Abandon session on failure
    try { execSync(`${ADB} shell pm install-abandon ${sessionId}`, { timeout: 10000 }); } catch {}
    throw e;
  } finally {
    // Cleanup temp files on device
    for (let i = 0; i < apkFiles.length; i++) {
      try { execSync(`${ADB} shell rm -f /data/local/tmp/split_${i}.apk`, { timeout: 10000 }); } catch {}
    }
  }
}

/** Compose a helpful error message from multiple failed strategies */
function composeInstallError(
  err1: string, err2: string, err3: string,
  abiCheck: { deviceAbis: string[]; xapkAbis: string[] }
): Error {
  const errors = [err1, err2, err3].filter(Boolean);

  // Check for known error codes and provide actionable messages
  const allErrors = errors.join(' ');

  if (allErrors.includes('NO_MATCHING_ABIS') && allErrors.includes('MISSING_SPLIT')) {
    const deviceAbiStr = abiCheck.deviceAbis.map(a => a.replace(/_/g, '-')).join(', ') || 'unknown';
    const xapkAbiStr = abiCheck.xapkAbis.map(a => a.replace(/_/g, '-')).join(', ') || 'unknown';
    return new Error(
      `Installation failed due to ABI incompatibility.\n` +
      `The app requires native libraries for [${xapkAbiStr}], but your device only supports [${deviceAbiStr}].\n` +
      `The app also requires the ABI split to be present (MISSING_SPLIT), making it impossible to skip.\n\n` +
      `Solutions:\n` +
      `1. Download the ${deviceAbiStr} or universal version of this app\n` +
      `2. Use an emulator image with 32-bit ABI support (e.g., a Google Play image that includes both arm64-v8a and armeabi-v7a)\n` +
      `3. Download the app directly from the Play Store on the emulator`
    );
  }

  if (allErrors.includes('NO_MATCHING_ABIS')) {
    return new Error(
      `Installation failed: INSTALL_FAILED_NO_MATCHING_ABIS.\n` +
      `The app's native libraries are not compatible with your device's CPU architecture.\n` +
      `Device ABIs: ${abiCheck.deviceAbis.join(', ') || 'unknown'}\n` +
      `App ABIs: ${abiCheck.xapkAbis.join(', ') || 'unknown'}\n\n` +
      `Try downloading a version compatible with your device's architecture.`
    );
  }

  if (allErrors.includes('MISSING_SPLIT')) {
    return new Error(
      `Installation failed: INSTALL_FAILED_MISSING_SPLIT.\n` +
      `The app requires split APKs that could not be resolved for your device.\n` +
      `Try downloading a universal (non-split) APK version of the app.`
    );
  }

  // Generic error
  return new Error(`XAPK installation failed after trying multiple strategies:\n${errors.join('\n')}`);
}

function findApkFiles(dir: string): string[] {
  const results: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findApkFiles(fullPath));
    } else if (entry.name.endsWith('.apk')) {
      results.push(fullPath);
    }
  }
  return results;
}

// Known ABI names used in split APK config files
const KNOWN_ABIS = ['armeabi_v7a', 'armeabi', 'arm64_v8a', 'x86', 'x86_64', 'mips', 'mips64'];

function getDeviceAbi(): string {
  try {
    const abi = execSync(`${ADB} shell getprop ro.product.cpu.abi`, { encoding: 'utf-8', timeout: 10000 }).trim();
    // ADB returns e.g. "x86_64" or "arm64-v8a"; normalize dashes to underscores for matching
    return abi.replace(/-/g, '_');
  } catch {
    return '';
  }
}

function getDeviceAbiList(): string[] {
  try {
    const abiList = execSync(`${ADB} shell getprop ro.product.cpu.abilist`, { encoding: 'utf-8', timeout: 10000 }).trim();
    // Returns e.g. "x86_64,x86" — normalize and split
    return abiList.split(',').map(a => a.trim().replace(/-/g, '_')).filter(Boolean);
  } catch {
    const primary = getDeviceAbi();
    return primary ? [primary] : [];
  }
}

function isAbiConfigApk(filename: string): boolean {
  const base = path.basename(filename, '.apk').toLowerCase();
  // Match patterns like "config.armeabi_v7a", "config.x86_64", "config.arm64_v8a"
  for (const abi of KNOWN_ABIS) {
    if (base === `config.${abi}` || base === abi) return true;
  }
  return false;
}

function filterApksForDevice(apkFiles: string[]): string[] {
  const deviceAbis = getDeviceAbiList();
  console.log(`[XAPK] Device supported ABIs: ${deviceAbis.join(', ')}`);

  const abiApks: string[] = [];
  const nonAbiApks: string[] = [];

  for (const apk of apkFiles) {
    if (isAbiConfigApk(apk)) {
      abiApks.push(apk);
    } else {
      nonAbiApks.push(apk);
    }
  }

  if (abiApks.length === 0) {
    // No ABI-specific splits, return all
    return apkFiles;
  }

  // Find matching ABI splits
  const matchingAbiApks = abiApks.filter(apk => {
    const base = path.basename(apk, '.apk').toLowerCase();
    return deviceAbis.some(abi => base === `config.${abi}` || base === abi);
  });

  console.log(`[XAPK] ABI splits found: ${abiApks.map(f => path.basename(f)).join(', ')}`);
  console.log(`[XAPK] Matching ABI splits: ${matchingAbiApks.map(f => path.basename(f)).join(', ') || 'none'}`);

  // Return non-ABI APKs + matching ABI APKs (if any)
  // If no matching ABI, just skip ABI splits entirely — app may still work
  return [...nonAbiApks, ...matchingAbiApks];
}

function extractPackageId(apkPath: string): string {
  try {
    const aapt = path.join(ANDROID_HOME, 'build-tools');
    // Find latest build-tools version
    const versions = fs.readdirSync(aapt).sort().reverse();
    if (versions.length > 0) {
      const aaptBin = path.join(aapt, versions[0], 'aapt');
      if (fs.existsSync(aaptBin)) {
        const out = execSync(`"${aaptBin}" dump badging "${apkPath}" 2>/dev/null | head -1`, {
          encoding: 'utf-8',
          timeout: 15000,
        });
        const match = out.match(/package:\s*name='([^']+)'/);
        if (match) return match[1];
      }
    }
  } catch {}
  return '';
}

function guessPackageFromFilename(filename: string): string {
  // e.g. "com.example.app_v1.2.apk" → "com.example.app"
  const base = path.basename(filename, path.extname(filename));
  // Remove version suffixes
  const cleaned = base.replace(/[_-]v?\d+[\d.]*.*$/i, '').replace(/[_-]APKPure$/i, '');
  // If it looks like a package name (has dots), return it
  if (cleaned.includes('.') && /^[a-zA-Z]/.test(cleaned)) {
    return cleaned.replace(/\s+/g, '');
  }
  return `unknown.${cleaned.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()}`;
}

// ─── 1. Discover installed apps from emulator ───
export async function discoverApps(): Promise<AppInfo[]> {
  const raw = adb('shell pm list packages -3');

  // If ADB returned an error (no devices, command failed, etc.), return empty
  if (
    !raw ||
    raw.toLowerCase().includes('no devices') ||
    raw.toLowerCase().includes('command failed') ||
    raw.toLowerCase().includes('error') ||
    raw.toLowerCase().includes('cannot connect') ||
    raw.toLowerCase().includes('adb:')
  ) {
    return [];
  }

  const packages = raw
    .split('\n')
    .map((l) => l.replace('package:', '').trim())
    .filter((pkg) => pkg && /^[a-zA-Z][\w.]*$/.test(pkg)); // Only valid package names

  return packages.map((pkg) => ({
    packageId: pkg,
    appName: pkg.split('.').pop() || pkg,
    appDescription: '',
    appCategory: 'unknown',
    source: 'emulator' as const,
  }));
}

// ─── 2. Analyze an app via screenshot + UI dump ───
export async function analyzeApp(packageId: string): Promise<AppInfo> {
  // Launch the app
  adb(`shell monkey -p ${packageId} -c android.intent.category.LAUNCHER 1`);
  await sleep(3000);

  // Take screenshot
  const screenshotPath = `/tmp/app_screen_${Date.now()}.png`;
  adb(`exec-out screencap -p > ${screenshotPath}`);

  // Get UI hierarchy
  adb('shell uiautomator dump /sdcard/window_dump.xml');
  const uiDump = adb('shell cat /sdcard/window_dump.xml');

  // Ask Claude to analyze
  const analysis = await askClaudeJSON<{
    appName: string;
    appDescription: string;
    appCategory: string;
    screens: { name: string; elements: string[]; description: string }[];
  }>(
    `You are a mobile app QA analyst. Analyze the UI hierarchy XML of an Android app and return a JSON object with: appName, appDescription, appCategory, and screens (array of {name, elements[], description}).`,
    `Package: ${packageId}\n\nUI Hierarchy:\n${uiDump.substring(0, 8000)}`
  );

  return {
    packageId,
    appName: analysis.appName,
    appDescription: analysis.appDescription,
    appCategory: analysis.appCategory,
    source: 'emulator',
    screens: analysis.screens,
  };
}

// ─── 3. Generate Maestro test flows ───
export async function generateFlows(
  app: AppInfo,
  testTypes: TestType[] = ['smoke', 'exploration']
): Promise<GeneratedFlow[]> {
  const prompt = `Generate Maestro YAML test flows for this Android app.

App: ${app.appName} (${app.packageId})
Description: ${app.appDescription}
Category: ${app.appCategory}
Screens: ${JSON.stringify(app.screens || [], null, 2)}

Test types requested: ${testTypes.join(', ')}

Return a JSON array of objects with: name, filename, yaml (the Maestro YAML content), description, testType.
Each flow should be a valid Maestro YAML that:
- Starts with appId: ${app.packageId}
- Uses launchApp, tapOn, assertVisible, inputText, scroll, back, etc.
- Has realistic test scenarios

Generate 2-4 flows covering the requested test types.`;

  const flows = await askClaudeJSON<GeneratedFlow[]>(
    'You are a mobile QA automation expert specializing in Maestro test framework. Generate valid Maestro YAML test flows. Return ONLY a JSON array.',
    prompt
  );

  // Save flows to disk
  ensureDir(FLOWS_DIR);
  for (const flow of flows) {
    const filePath = path.join(FLOWS_DIR, flow.filename);
    fs.writeFileSync(filePath, flow.yaml, 'utf-8');
  }

  return flows;
}

// ─── 4. Execute a single Maestro flow ───
export async function executeFlow(flow: GeneratedFlow): Promise<FlowExecutionResult> {
  const runId = uuid();
  const filePath = path.join(FLOWS_DIR, flow.filename);
  const start = Date.now();

  if (!fs.existsSync(filePath)) {
    ensureDir(FLOWS_DIR);
    fs.writeFileSync(filePath, flow.yaml, 'utf-8');
  }

  try {
    const output = execSync(`maestro test ${filePath} --no-ansi 2>&1`, {
      encoding: 'utf-8',
      timeout: 120000,
      env: { ...process.env, ANDROID_HOME },
    });

    return {
      success: !output.toLowerCase().includes('failed'),
      flowName: flow.name,
      duration_ms: Date.now() - start,
      output,
      screenshots: [],
      run_id: runId,
    };
  } catch (e: any) {
    return {
      success: false,
      flowName: flow.name,
      duration_ms: Date.now() - start,
      output: e.stdout?.toString() || '',
      screenshots: [],
      error: e.message,
      run_id: runId,
    };
  }
}

// ─── 5. Full test session orchestrator ───
export async function runTestSession(
  packageId: string,
  testTypes: TestType[] = ['smoke', 'exploration']
): Promise<TestSession> {
  const sessionId = uuid();
  const session: TestSession = {
    id: sessionId,
    app: { packageId, appName: packageId, appDescription: '', appCategory: '', source: 'emulator' },
    status: 'discovering',
    flows: [],
    results: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  sessions.set(sessionId, session);

  try {
    // Step 1: Analyze app
    session.app = await analyzeApp(packageId);
    session.status = 'generating';
    session.updatedAt = new Date().toISOString();

    // Step 2: Generate flows
    session.flows = await generateFlows(session.app, testTypes);
    session.status = 'executing';
    session.updatedAt = new Date().toISOString();

    // Step 3: Execute flows
    for (const flow of session.flows) {
      const result = await executeFlow(flow);
      session.results.push(result);
      session.updatedAt = new Date().toISOString();
    }

    // Step 4: Compute summary
    session.summary = computeSummary(session.results);
    session.status = 'completed';
  } catch (err: any) {
    session.status = 'error';
    session.updatedAt = new Date().toISOString();
  }

  session.updatedAt = new Date().toISOString();
  return session;
}

function computeSummary(results: FlowExecutionResult[]): TestSummary {
  const passed = results.filter((r) => r.success).length;
  const failed = results.filter((r) => !r.success).length;
  const totalDuration = results.reduce((sum, r) => sum + r.duration_ms, 0);
  return {
    totalFlows: results.length,
    passed,
    failed,
    skipped: 0,
    totalDuration_ms: totalDuration,
    passRate: results.length > 0 ? (passed / results.length) * 100 : 0,
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}