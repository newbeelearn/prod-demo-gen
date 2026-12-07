// The voices a speech server offers, for suggestions in the interface. Kokoro-FastAPI answers
// GET <baseURL>/audio/voices with { "voices": ["af_heart", ...] }; servers without that route give an empty list.

export interface VoiceList {
  voices: string[];
  error: string | null;
}

export function parseVoices(body: unknown): string[] {
  const list = Array.isArray(body)
    ? body
    : typeof body === 'object' && body !== null && Array.isArray((body as { voices?: unknown }).voices)
      ? (body as { voices: unknown[] }).voices
      : [];
  const names = list
    .map((v) => (typeof v === 'string' ? v : typeof v === 'object' && v !== null ? ((v as { id?: unknown; name?: unknown }).id ?? (v as { name?: unknown }).name) : null))
    .filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  return [...new Set(names)].sort();
}

export async function listVoices(baseURL: string, apiKey?: string, timeoutMs = 3000): Promise<VoiceList> {
  const url = `${baseURL.replace(/\/+$/, '')}/audio/voices`;
  try {
    const res = await fetch(url, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { voices: [], error: `${url} answered ${res.status}; type the voice name yourself` };
    return { voices: parseVoices(await res.json()), error: null };
  } catch (e) {
    return { voices: [], error: `${url}: ${(e as Error).message}; type the voice name yourself` };
  }
}
