import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Wifi,
  WifiOff,
  ArrowLeft,
  Home,
  Square,
  Type,
  RotateCcw,
  ChevronUp,
  ChevronDown,
  Send,
  Keyboard,
  X,
} from 'lucide-react';

interface EmulatorStatus {
  connected: boolean;
  deviceName: string | null;
  width: number;
  height: number;
}

export default function EmulatorView() {
  const [status, setStatus] = useState<EmulatorStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [imgSrc, setImgSrc] = useState<string>('');
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [fps, setFps] = useState(2); // screenshots per second
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [interacting, setInteracting] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Fetch emulator status
  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/emulator/status');
      const json = await res.json();
      setStatus(json.data);
    } catch {
      setStatus({ connected: false, deviceName: null, width: 0, height: 0 });
    } finally {
      setLoading(false);
    }
  }, []);

  // Capture screenshot
  const captureScreenshot = useCallback(async () => {
    try {
      const res = await fetch(`/api/emulator/screenshot?t=${Date.now()}`);
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setImgSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch {
      // ignore screenshot errors silently
    }
  }, []);

  // Init: check status
  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  // Auto-refresh screenshots
  useEffect(() => {
    if (autoRefresh && status?.connected) {
      captureScreenshot();
      intervalRef.current = setInterval(captureScreenshot, 1000 / fps);
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [autoRefresh, status?.connected, fps, captureScreenshot]);

  // Cleanup blob URLs on unmount
  useEffect(() => {
    return () => {
      if (imgSrc) URL.revokeObjectURL(imgSrc);
    };
  }, []);

  // Handle click on emulator screen → translate to ADB tap
  const handleScreenClick = async (e: React.MouseEvent<HTMLImageElement>) => {
    if (!status?.connected || !imgRef.current) return;
    setInteracting(true);

    const rect = imgRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    // Scale to actual emulator resolution
    const scaleX = status.width / rect.width;
    const scaleY = status.height / rect.height;
    const adbX = clickX * scaleX;
    const adbY = clickY * scaleY;

    try {
      await fetch('/api/emulator/tap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ x: adbX, y: adbY }),
      });
      // Refresh screenshot after tap
      setTimeout(captureScreenshot, 300);
    } catch {}
    setInteracting(false);
  };

  // Handle swipe (drag on the emulator screen)
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  const handleMouseDown = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    dragStart.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handleMouseUp = async (e: React.MouseEvent<HTMLImageElement>) => {
    if (!status?.connected || !imgRef.current || !dragStart.current) return;

    const rect = imgRef.current.getBoundingClientRect();
    const endX = e.clientX - rect.left;
    const endY = e.clientY - rect.top;

    const dx = Math.abs(endX - dragStart.current.x);
    const dy = Math.abs(endY - dragStart.current.y);

    // Only treat as swipe if distance > 20px on screen
    if (dx > 20 || dy > 20) {
      const scaleX = status.width / rect.width;
      const scaleY = status.height / rect.height;

      try {
        await fetch('/api/emulator/swipe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            x1: dragStart.current.x * scaleX,
            y1: dragStart.current.y * scaleY,
            x2: endX * scaleX,
            y2: endY * scaleY,
            duration: 300,
          }),
        });
        setTimeout(captureScreenshot, 400);
      } catch {}
    }

    dragStart.current = null;
  };

  // Send key event
  const sendKey = async (keycode: number) => {
    try {
      await fetch('/api/emulator/key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keycode }),
      });
      setTimeout(captureScreenshot, 300);
    } catch {}
  };

  // Send text
  const sendText = async () => {
    if (!textInput.trim()) return;
    try {
      await fetch('/api/emulator/type', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: textInput }),
      });
      setTextInput('');
      setTimeout(captureScreenshot, 300);
    } catch {}
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-gray-500">
        <div className="animate-pulse">Connecting to emulator...</div>
      </div>
    );
  }

  if (!status?.connected) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 text-gray-500">
        <WifiOff size={48} className="text-gray-600" />
        <p className="text-sm font-medium">Emulator not connected</p>
        <p className="text-xs text-gray-600 text-center max-w-48">
          Start an Android emulator and make sure ADB is running
        </p>
        <button
          onClick={() => {
            setLoading(true);
            fetchStatus();
          }}
          className="mt-2 flex items-center gap-1 bg-gray-800 hover:bg-gray-700 px-3 py-1.5 rounded text-xs font-medium text-gray-300"
        >
          <RotateCcw size={12} />
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header bar */}
      <div className="flex items-center justify-between px-3 py-2 bg-gray-900 border-b border-gray-800 rounded-t-lg">
        <div className="flex items-center gap-2">
          <Wifi size={14} className="text-green-400" />
          <span className="text-xs text-gray-400 font-mono">{status.deviceName}</span>
          <span className="text-xs text-gray-600">
            {status.width}×{status.height}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-xs text-gray-500 cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="w-3 h-3 accent-cyan-500"
            />
            Live
          </label>
          <select
            value={fps}
            onChange={(e) => setFps(Number(e.target.value))}
            className="bg-gray-800 border border-gray-700 rounded px-1 py-0.5 text-xs text-gray-400"
          >
            <option value={1}>1 fps</option>
            <option value={2}>2 fps</option>
            <option value={4}>4 fps</option>
            <option value={5}>5 fps</option>
          </select>
          <button
            onClick={captureScreenshot}
            className="p-1 hover:bg-gray-800 rounded text-gray-500 hover:text-gray-300"
            title="Refresh screenshot"
          >
            <RotateCcw size={12} />
          </button>
        </div>
      </div>

      {/* Emulator Screen */}
      <div className="flex-1 bg-black flex items-center justify-center overflow-hidden relative min-h-0">
        {imgSrc ? (
          <img
            ref={imgRef}
            src={imgSrc}
            alt="Emulator Screen"
            className="max-h-full max-w-full object-contain cursor-crosshair select-none"
            draggable={false}
            onClick={handleScreenClick}
            onMouseDown={handleMouseDown}
            onMouseUp={handleMouseUp}
          />
        ) : (
          <div className="text-gray-600 text-sm animate-pulse">Capturing screen...</div>
        )}
        {interacting && (
          <div className="absolute inset-0 bg-white/5 pointer-events-none" />
        )}
      </div>

      {/* Navigation Bar */}
      <div className="flex items-center justify-center gap-6 px-3 py-2 bg-gray-900 border-t border-gray-800">
        <button
          onClick={() => sendKey(4)}
          className="p-2 hover:bg-gray-800 rounded text-gray-400 hover:text-white transition-colors"
          title="Back"
        >
          <ArrowLeft size={18} />
        </button>
        <button
          onClick={() => sendKey(3)}
          className="p-2 hover:bg-gray-800 rounded text-gray-400 hover:text-white transition-colors"
          title="Home"
        >
          <Home size={18} />
        </button>
        <button
          onClick={() => sendKey(187)}
          className="p-2 hover:bg-gray-800 rounded text-gray-400 hover:text-white transition-colors"
          title="Recent Apps"
        >
          <Square size={18} />
        </button>
        <div className="w-px h-5 bg-gray-700" />
        <button
          onClick={() => setShowKeyboard(!showKeyboard)}
          className={`p-2 rounded transition-colors ${
            showKeyboard
              ? 'bg-cyan-600/20 text-cyan-400'
              : 'hover:bg-gray-800 text-gray-400 hover:text-white'
          }`}
          title="Toggle Keyboard"
        >
          <Keyboard size={18} />
        </button>
        <button
          onClick={() => sendKey(19)}
          className="p-1.5 hover:bg-gray-800 rounded text-gray-400 hover:text-white transition-colors"
          title="Volume Up"
        >
          <ChevronUp size={16} />
        </button>
        <button
          onClick={() => sendKey(20)}
          className="p-1.5 hover:bg-gray-800 rounded text-gray-400 hover:text-white transition-colors"
          title="Volume Down"
        >
          <ChevronDown size={16} />
        </button>
      </div>

      {/* Text Input Bar */}
      {showKeyboard && (
        <div className="flex items-center gap-2 px-3 py-2 bg-gray-900 border-t border-gray-800 rounded-b-lg">
          <input
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') sendText();
            }}
            placeholder="Type text to send..."
            className="flex-1 bg-gray-800 border border-gray-700 rounded px-2 py-1.5 text-sm text-gray-200 focus:outline-none focus:border-cyan-500"
            autoFocus
          />
          <button
            onClick={sendText}
            disabled={!textInput.trim()}
            className="p-1.5 bg-cyan-600 hover:bg-cyan-700 disabled:opacity-40 rounded text-white"
            title="Send text"
          >
            <Send size={14} />
          </button>
          <button
            onClick={() => sendKey(67)}
            className="p-1.5 hover:bg-gray-800 rounded text-gray-400 hover:text-white"
            title="Backspace"
          >
            <X size={14} />
          </button>
          <button
            onClick={() => sendKey(66)}
            className="px-2 py-1 bg-gray-800 hover:bg-gray-700 rounded text-xs text-gray-300 font-medium"
            title="Enter"
          >
            Enter
          </button>
        </div>
      )}
    </div>
  );
}