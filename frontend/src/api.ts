const BASE = 'http://localhost:3002/api';

async function request<T>(url: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${url}`, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const json = await res.json();
  if (json.error) throw new Error(json.error.message);
  return json.data as T;
}

// ─── Apps ───
export const uploadApk = async (
  file: File,
  onProgress?: (phase: string) => void
): Promise<{ packageId: string; output: string }> => {
  const formData = new FormData();
  formData.append('file', file);

  // Use XMLHttpRequest for upload progress tracking
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const TIMEOUT_MS = 300000; // 5 minutes

    xhr.open('POST', `${BASE}/apps/upload`);
    xhr.timeout = TIMEOUT_MS;
    xhr.responseType = 'json';

    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable && onProgress) {
        const pct = Math.round((e.loaded / e.total) * 100);
        if (pct < 100) {
          onProgress(`Uploading... ${pct}%`);
        } else {
          onProgress('Installing on emulator...');
        }
      }
    });

    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const json = xhr.response;
        if (json?.error) {
          reject(new Error(json.error.message));
        } else {
          resolve(json.data);
        }
      } else {
        const json = xhr.response;
        const msg = json?.error?.message || `Upload failed with status ${xhr.status}`;
        reject(new Error(msg));
      }
    });

    xhr.addEventListener('error', () => {
      reject(new Error('Network error during upload. Check that the backend is running.'));
    });

    xhr.addEventListener('timeout', () => {
      reject(new Error('Upload timed out. The file may be too large or the emulator install is taking too long.'));
    });

    xhr.addEventListener('abort', () => {
      reject(new Error('Upload was cancelled.'));
    });

    xhr.send(formData);
  });
};

export const getApps = () => request<any[]>('/apps');
export const analyzeApp = (packageId: string) =>
  request<any>(`/apps/${packageId}/analyze`, { method: 'POST' });
export const generateFlows = (packageId: string, testTypes: string[]) =>
  request<any[]>(`/apps/${packageId}/generate`, {
    method: 'POST',
    body: JSON.stringify({ testTypes }),
  });

// ─── Flows ───
export const executeFlow = (flow: any) =>
  request<any>('/flows/execute', { method: 'POST', body: JSON.stringify({ flow }) });

// ─── Sessions ───
export const startSession = (packageId: string, testTypes: string[]) =>
  request<any>('/sessions', { method: 'POST', body: JSON.stringify({ packageId, testTypes }) });
export const getSessions = () => request<any[]>('/sessions');
export const getSession = (id: string) => request<any>(`/sessions/${id}`);