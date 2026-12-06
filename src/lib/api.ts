let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  status: number;
  validationErrors?: Array<{ row: number; nisn: string; message: string }>;

  constructor(
    message: string,
    status: number,
    validationErrors?: Array<{ row: number; nisn: string; message: string }>
  ) {
    super(message);
    this.status = status;
    this.validationErrors = validationErrors;
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    let message = `Permintaan gagal (${res.status})`;
    let validationErrors: Array<{ row: number; nisn: string; message: string }> | undefined;
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as {
        error?: string;
        validationErrors?: Array<{ row: number; nisn: string; message: string }>;
      };
      if (data.error) message = data.error;
      if (data.validationErrors) validationErrors = data.validationErrors;
    }
    throw new ApiError(message, res.status, validationErrors);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return {} as T;
}

export async function downloadAuthenticatedFile(url: string, fallbackFilename: string): Promise<void> {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error('Gagal mengunduh file template.');
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(objectUrl);
}
