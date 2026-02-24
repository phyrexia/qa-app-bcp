import { useRef, useState } from 'react';
import { analyzeApp, startSession, uploadApk } from '../api';
import { Loader2, Play, Search, Upload, CheckCircle2, XCircle } from 'lucide-react';
import EmulatorView from '../components/EmulatorView';

const TEST_TYPES = ['smoke', 'regression', 'accessibility', 'performance', 'security'];

export default function AppTesting() {
  const [packageId, setPackageId] = useState('');
  const [analysis, setAnalysis] = useState<any>(null);
  const [selectedTypes, setSelectedTypes] = useState<string[]>(['smoke', 'regression']);
  const [analyzing, setAnalyzing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [session, setSession] = useState<any>(null);
  const [error, setError] = useState('');

  // Upload state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadPhase, setUploadPhase] = useState('Uploading...');
  const [uploadResult, setUploadResult] = useState<{ packageId: string; output: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const handleAnalyze = async () => {
    if (!packageId.trim()) return;
    setAnalyzing(true);
    setError('');
    setAnalysis(null);
    try {
      const result = await analyzeApp(packageId.trim());
      setAnalysis(result);
    } catch (e: any) {
      setError(e.message || 'Analysis failed');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleStart = async () => {
    setStarting(true);
    setError('');
    try {
      const result = await startSession(packageId.trim(), selectedTypes);
      setSession(result);
    } catch (e: any) {
      setError(e.message || 'Failed to start session');
    } finally {
      setStarting(false);
    }
  };

  const toggleType = (t: string) =>
    setSelectedTypes((prev) =>
      prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]
    );

  const handleFileUpload = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext !== 'apk' && ext !== 'xapk' && ext !== 'apkm' && ext !== 'apks') {
      setError('Only .apk, .xapk, .apkm, and .apks files are supported');
      return;
    }
    setUploading(true);
    setUploadPhase('Uploading...');
    setError('');
    setUploadResult(null);
    try {
      const result = await uploadApk(file, (phase) => setUploadPhase(phase));
      setUploadResult(result);
      // Auto-fill the package ID
      if (result.packageId) {
        setPackageId(result.packageId);
      }
    } catch (e: any) {
      setError(e.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFileUpload(file);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFileUpload(file);
    // Reset input so same file can be selected again
    e.target.value = '';
  };

  return (
    <div className="flex gap-6 h-[calc(100vh-3rem)]">
      {/* Left Panel: Controls */}
      <div className="flex-1 overflow-auto pr-2">
        <h1 className="text-2xl font-bold mb-6">App Testing</h1>

        {/* ── Upload APK/XAPK Section ── */}
        <div className="mb-8">
          <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
            Upload APK / XAPK
          </h2>
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-colors ${
              dragOver
                ? 'border-cyan-400 bg-cyan-900/20'
                : 'border-gray-700 hover:border-gray-500 bg-gray-900/50'
            } ${uploading ? 'pointer-events-none opacity-60' : ''}`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".apk,.xapk,.apkm,.apks"
              onChange={handleFileInputChange}
              className="hidden"
            />
            {uploading ? (
              <div className="flex flex-col items-center gap-2">
                <Loader2 size={32} className="animate-spin text-cyan-400" />
                <p className="text-sm text-gray-400">{uploadPhase}</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
                <Upload size={32} className="text-gray-500" />
                <p className="text-sm text-gray-300">
                  Drop an <span className="text-cyan-400 font-medium">.apk</span>, <span className="text-cyan-400 font-medium">.xapk</span>, or <span className="text-cyan-400 font-medium">.apkm</span> file here, or click to browse
                </p>
                <p className="text-xs text-gray-600">Max 500 MB</p>
              </div>
            )}
          </div>

          {/* Upload result */}
          {uploadResult && (
            <div className="mt-3 bg-gray-900 border border-gray-800 rounded-lg p-3">
              <div className="flex items-center gap-2 mb-1">
                {uploadResult.output.toLowerCase().includes('success') ? (
                  <CheckCircle2 size={16} className="text-green-400" />
                ) : (
                  <XCircle size={16} className="text-yellow-400" />
                )}
                <span className="text-sm font-medium">
                  Package: <code className="text-cyan-400">{uploadResult.packageId}</code>
                </span>
              </div>
              <pre className="text-xs text-gray-500 mt-1 whitespace-pre-wrap max-h-24 overflow-auto">
                {uploadResult.output}
              </pre>
            </div>
          )}
        </div>

        {/* ── Package ID input + Analyze ── */}
        <div className="mb-8">
          <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">
            Analyze & Test
          </h2>
          <div className="flex gap-2 mb-4">
            <input
              value={packageId}
              onChange={(e) => setPackageId(e.target.value)}
              placeholder="com.example.app"
              className="flex-1 bg-gray-900 border border-gray-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-cyan-500"
            />
            <button
              onClick={handleAnalyze}
              disabled={analyzing || !packageId.trim()}
              className="flex items-center gap-1 bg-cyan-600 hover:bg-cyan-700 disabled:opacity-50 px-4 py-2 rounded text-sm font-medium"
            >
              {analyzing ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
              Analyze
            </button>
          </div>
        </div>

        {error && (
          <div className="bg-red-900/30 border border-red-800 text-red-400 rounded p-3 mb-4 text-sm">
            {error}
          </div>
        )}

        {/* Analysis result */}
        {analysis && (
          <div className="bg-gray-900 border border-gray-800 rounded-lg p-4 mb-6">
            <h2 className="font-semibold mb-2">Analysis: {analysis.packageId}</h2>
            <p className="text-sm text-gray-400 mb-3">{analysis.summary}</p>

            {analysis.screens && (
              <div className="mb-3">
                <p className="text-xs text-gray-500 uppercase mb-1">Detected Screens</p>
                <div className="flex flex-wrap gap-1">
                  {analysis.screens.map((s: any, i: number) => (
                    <span
                      key={typeof s === 'string' ? s : s?.name ?? i}
                      className="bg-gray-800 px-2 py-0.5 rounded text-xs"
                    >
                      {typeof s === 'string' ? s : s?.name ?? JSON.stringify(s)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Test type selection */}
            <div className="mb-4">
              <p className="text-xs text-gray-500 uppercase mb-2">Test Types</p>
              <div className="flex flex-wrap gap-2">
                {TEST_TYPES.map((t) => (
                  <button
                    key={t}
                    onClick={() => toggleType(t)}
                    className={`px-3 py-1 rounded text-xs font-medium border ${
                      selectedTypes.includes(t)
                        ? 'border-cyan-500 bg-cyan-600/20 text-cyan-400'
                        : 'border-gray-700 text-gray-500 hover:text-gray-300'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={handleStart}
              disabled={starting || selectedTypes.length === 0}
              className="flex items-center gap-1 bg-green-600 hover:bg-green-700 disabled:opacity-50 px-4 py-2 rounded text-sm font-medium"
            >
              {starting ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
              Start Test Session
            </button>
          </div>
        )}

        {/* Session result */}
        {session && (
          <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
            <h2 className="font-semibold mb-2">Session Started</h2>
            <p className="text-sm text-gray-400 mb-2">
              ID: <code className="text-cyan-400">{session.id}</code>
            </p>
            <p className="text-sm text-gray-400">
              Status: <span className="text-yellow-400">{session.status}</span>
            </p>
            {session.flows && session.flows.length > 0 && (
              <div className="mt-3">
                <p className="text-xs text-gray-500 uppercase mb-1">Generated Flows</p>
                {session.flows.map((f: any, i: number) => (
                  <div key={i} className="bg-gray-800 rounded p-2 mb-1 text-xs">
                    <span className="text-cyan-400 font-medium">{f.name}</span>
                    <span className="text-gray-500 ml-2">({f.type})</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Panel: Emulator */}
      <div className="w-[340px] flex-shrink-0 border border-gray-800 rounded-lg overflow-hidden bg-gray-950">
        <EmulatorView />
      </div>
    </div>
  );
}