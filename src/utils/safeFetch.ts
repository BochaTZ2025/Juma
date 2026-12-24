/**
 * Safe JSON response reader that never crashes with
 * `Unexpected token '<', "<!doctype "... is not valid JSON`
 * when a proxy, CDN, or service worker returns HTML.
 */
export async function safeReadJson<T = Record<string, unknown>>(res: Response): Promise<T> {
  const raw = await res.text();
  const trimmed = raw.trim();
  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} (${res.statusText || 'Empty response'})`);
    }
    return {} as T;
  }

  if (trimmed.startsWith('<')) {
    const snippet = trimmed
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
    throw new Error(
      `Server returned an HTML error page instead of JSON (HTTP ${res.status}${snippet ? `: ${snippet}` : ''})`
    );
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(`Invalid JSON response from server (HTTP ${res.status}): ${trimmed.slice(0, 120)}`);
  }
}

export async function safeReadJsonOrNull<T = unknown>(res: Response): Promise<T | null> {
  try {
    return await safeReadJson<T>(res);
  } catch {
    return null;
  }
}
