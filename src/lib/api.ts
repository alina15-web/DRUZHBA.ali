let inMemoryToken = '';
let inMemoryAdminToken = '';

export function setMemoryToken(token: string): void {
  inMemoryToken = token;
}

export function getMemoryToken(): string {
  return inMemoryToken;
}

export function setMemoryAdminToken(token: string): void {
  inMemoryAdminToken = token;
}

export function getMemoryAdminToken(): string {
  return inMemoryAdminToken;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');

  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (inMemoryAdminToken && !headers.has('X-Admin-Token')) {
    headers.set('X-Admin-Token', inMemoryAdminToken);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

/** Creates (or returns the existing) guest profile so a visitor can post without registering. */
export async function createGuestSession<U>(contact: { name: string; phone: string; whatsapp: string; region?: string }): Promise<U> {
  const data = await apiRequest<{ user: U; token?: string }>('/api/v1/auth/guest', {
    method: 'POST',
    body: JSON.stringify(contact),
  });
  if (data.token) setMemoryToken(data.token);
  return data.user;
}

// One file per request: hosted functions accept bodies of a few MB at most
export async function uploadImages(files: FileList | File[]): Promise<string[]> {
  const urls: string[] = [];
  for (const file of Array.from(files).slice(0, 6)) {
    const formData = new FormData();
    formData.append('images', file);
    const data = await apiRequest<{ urls: string[] }>('/api/upload', {
      method: 'POST',
      body: formData,
    });
    urls.push(...data.urls);
  }
  return urls;
}

export async function uploadVideo(file: File): Promise<string> {
  const formData = new FormData();
  formData.append('video', file);
  const data = await apiRequest<{ url: string }>('/api/upload-video', {
    method: 'POST',
    body: formData,
  });
  return data.url;
}

export function formatPrice(price: number, currency: string, negotiableText = 'Договорная'): string {
  if (!price || price <= 0) return negotiableText;
  const formatted = new Intl.NumberFormat('ru-RU').format(Math.round(price));
  return currency === 'USD' ? `$ ${formatted}` : `${formatted} сом`;
}

export function formatDateShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ru-RU', {
      day: '2-digit',
      month: 'short',
    });
  } catch {
    return '';
  }
}
