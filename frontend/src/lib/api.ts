import type {
  AnalysisResult,
  DatasetMetadata,
  GraphResponse,
  HistoryResponse,
  KeplerFetchResponse,
  MethodsResponse,
  MLHistoryResponse,
  MLMetricsReport,
  ModelStatus,
  Overview,
  PlanetPage,
  PredictionResult,
  TrainingProgress,
} from '../types';

export const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  formData?: FormData;
  timeoutMs?: number;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, formData, timeoutMs = 45000, signal } = options;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);

  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    let payload: BodyInit | undefined;
    if (formData) {
      payload = formData;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: payload,
      signal: controller.signal,
    });

    let data: unknown = null;
    const text = await response.text();
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }

    if (!response.ok) {
      const detail =
        data && typeof data === 'object' && 'detail' in data
          ? (data as { detail: unknown }).detail
          : null;
      let message = `Request failed with status ${response.status}.`;
      if (typeof detail === 'string') {
        message = detail;
      } else if (Array.isArray(detail) && detail.length > 0) {
        const first = detail[0] as { msg?: string };
        message = first?.msg ? `${first.msg}.` : message;
      }
      throw new ApiError(message, response.status);
    }
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === 'AbortError') {
      if (signal?.aborted) throw error;
      throw new ApiError('The request timed out. Check that the backend is running.', 408);
    }
    throw new ApiError(
      'Cannot reach the EXOPULSE API. Start the backend on http://127.0.0.1:8000 and try again.',
      0,
    );
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'An unexpected error occurred.';
}

export interface ExoplanetQuery {
  search?: string;
  method?: string;
  year?: number | null;
  sort?: string;
  limit?: number;
  offset?: number;
}

export const api = {
  health: () => request<{ status: string }>('/health', { timeoutMs: 8000 }),

  getExoplanets: (query: ExoplanetQuery = {}) => {
    const params = new URLSearchParams();
    if (query.search) params.set('search', query.search);
    if (query.method) params.set('method', query.method);
    if (query.year) params.set('year', String(query.year));
    if (query.sort) params.set('sort', query.sort);
    if (query.limit) params.set('limit', String(query.limit));
    if (query.offset) params.set('offset', String(query.offset));
    const qs = params.toString();
    return request<PlanetPage>(`/datasets/exoplanets${qs ? `?${qs}` : ''}`, { timeoutMs: 50000 });
  },

  getMethods: () => request<MethodsResponse>('/datasets/exoplanets/methods', { timeoutMs: 30000 }),

  getOverview: () => request<Overview>('/datasets/overview', { timeoutMs: 55000 }),

  getSampleAnalysis: () => request<AnalysisResult>('/analysis/sample', { timeoutMs: 30000 }),

  analyzeCurve: (payload: {
    name: string;
    source: string;
    is_demo: boolean;
    time: number[];
    flux: number[];
    time_unit: string;
    notes: string[];
  }) =>
    request<AnalysisResult>('/analysis/analyze', {
      method: 'POST',
      body: payload,
      timeoutMs: 45000,
    }),

  uploadCsv: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<AnalysisResult>('/analysis/upload', {
      method: 'POST',
      formData,
      timeoutMs: 60000,
    });
  },

  getHistory: (limit = 10) => request<HistoryResponse>(`/analysis/history?limit=${limit}`),

  getModelStatus: () => request<ModelStatus>('/predictions/model', { timeoutMs: 120000 }),

  predict: (payload: { time: number[]; flux: number[]; label: string; explain?: boolean }) =>
    request<PredictionResult>('/predictions/analyze', {
      method: 'POST',
      body: payload,
      timeoutMs: 120000,
    }),

  predictFile: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<PredictionResult>('/predictions/analyze-file', {
      method: 'POST',
      formData,
      timeoutMs: 90000,
    });
  },

  fetchKepler: (payload: { target: string; mission: 'Kepler' | 'TESS'; max_points: number }) =>
    request<KeplerFetchResponse>('/datasets/kepler/fetch', {
      method: 'POST',
      body: payload,
      timeoutMs: 180000,
    }),

  // Research ML API (/api/ml)
  getMlMetrics: () => request<MLMetricsReport>('/ml/metrics', { timeoutMs: 30000 }),

  getMlModelInfo: () => request<Record<string, unknown>>('/ml/model-info', { timeoutMs: 30000 }),

  getMlHistory: (limit = 20) => request<MLHistoryResponse>(`/ml/history?limit=${limit}`),

  getMlTrainingProgress: () => request<TrainingProgress>('/ml/training-progress', { timeoutMs: 30000 }),

  getMlDataset: () => request<DatasetMetadata>('/ml/dataset', { timeoutMs: 30000 }),

  getMlGraph: (k = 5) => request<GraphResponse>(`/ml/graph?k=${k}`, { timeoutMs: 60000 }),

  mlPredict: (payload: { time: number[]; flux: number[]; label: string; explain?: boolean }) =>
    request<PredictionResult>('/ml/predict', {
      method: 'POST',
      body: { ...payload, source: 'research-console' },
      timeoutMs: 150000,
    }),

  mlAnalyze: (payload: { time: number[]; flux: number[]; label: string }) =>
    request<PredictionResult>('/ml/analyze', {
      method: 'POST',
      body: { ...payload, source: 'research-console' },
      timeoutMs: 150000,
    }),

  mlUpload: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<PredictionResult>('/ml/upload', {
      method: 'POST',
      formData,
      timeoutMs: 180000,
    });
  },
};
