// ─── App Discovery Types ───
export interface AppInfo {
  packageId: string;
  appName: string;
  appDescription: string;
  appCategory: string;
  version?: string;
  source: 'emulator' | 'upload' | 'manual';
  screens?: ScreenInfo[];
}

export interface ScreenInfo {
  name: string;
  elements: string[];
  description: string;
}

// ─── Test Flow Types ───
export type TestType = 'smoke' | 'regression' | 'exploration' | 'performance';

export interface GeneratedFlow {
  name: string;
  filename: string;
  yaml: string;
  description: string;
  testType: TestType;
}

export interface FlowExecutionResult {
  success: boolean;
  flowName: string;
  duration_ms: number;
  output: string;
  screenshots: string[];
  error?: string;
  run_id: string;
}

// ─── Test Session Types ───
export type SessionStatus = 'idle' | 'discovering' | 'generating' | 'executing' | 'completed' | 'error';

export interface TestSession {
  id: string;
  app: AppInfo;
  status: SessionStatus;
  flows: GeneratedFlow[];
  results: FlowExecutionResult[];
  createdAt: string;
  updatedAt: string;
  summary?: TestSummary;
}

export interface TestSummary {
  totalFlows: number;
  passed: number;
  failed: number;
  skipped: number;
  totalDuration_ms: number;
  passRate: number;
}

// ─── K6 Performance Types ───
export interface K6Script {
  name: string;
  filename: string;
  script: string;
  description: string;
  targetEndpoint?: string;
}

export interface K6Result {
  scriptName: string;
  success: boolean;
  duration_ms: number;
  metrics: {
    http_req_duration_avg?: number;
    http_req_duration_p95?: number;
    http_reqs_count?: number;
    iterations?: number;
    vus_max?: number;
  };
  output: string;
  error?: string;
}

// ─── API Response Types ───
export interface ApiResponse<T> {
  data?: T;
  error?: { code: string; message: string };
}