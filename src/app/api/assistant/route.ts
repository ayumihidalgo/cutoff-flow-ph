import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { SYSTEM_PROMPT } from '@/lib/assistant-kb';
import { extractProposal } from '@/lib/proposal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Free Google Gemini API (get a key at https://aistudio.google.com/apikey, no card needed).
// Models are tried in order; if one is rate-limited or unavailable, the next is used.
const MODELS = (process.env.GEMINI_MODELS || 'gemini-3.5-flash,gemini-3.1-flash-lite,gemini-2.5-flash')
  .split(',').map((m) => m.trim()).filter(Boolean);
const apiUrl = (model: string) => `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
const MAX_MESSAGES = 12;
const MAX_CHARS = 2000;
const MAX_SNAPSHOT = 40_000;
const LIMIT = 20;              // questions per user ...
const WINDOW_MS = 10 * 60_000; // ... per 10 minutes (best effort: kept in memory per server instance)
const hits = new Map<string, number[]>();

const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req: Request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return json({ error: 'The assistant is not set up yet. Add GEMINI_API_KEY on the server.' }, 503);

  // 1. Only signed-in users may use the API key.
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Please sign in again.' }, 401);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: u, error: authErr } = await sb.auth.getUser(token);
  if (authErr || !u.user) return json({ error: 'Please sign in again.' }, 401);

  // 2. Simple per-user rate limit.
  const now = Date.now();
  const recent = (hits.get(u.user.id) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= LIMIT) return json({ error: 'You’re asking quickly. Please wait a few minutes and try again.' }, 429);
  hits.set(u.user.id, [...recent, now]);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);

  // 3. Validate input.
  let body: { messages?: unknown; snapshot?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'Bad request.' }, 400); }
  const raw = body.messages;
  if (!Array.isArray(raw) || raw.length === 0) return json({ error: 'Bad request.' }, 400);
  const messages = raw.slice(-MAX_MESSAGES).map((m) => ({
    role: (m as { role?: string })?.role === 'assistant' ? 'assistant' : 'user',
    content: String((m as { content?: unknown })?.content ?? '').slice(0, MAX_CHARS),
  }));
  while (messages.length && messages[0].role !== 'user') messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== 'user' || !messages[messages.length - 1].content.trim())
    return json({ error: 'Bad request.' }, 400);
  const snapshot = typeof body.snapshot === 'object' && body.snapshot ? JSON.stringify(body.snapshot) : '{}';
  if (snapshot.length > MAX_SNAPSHOT) return json({ error: 'Your plan is too large to analyze right now.' }, 413);

  // 4. Ask Gemini. The guide and the user's data go in the system instruction; the chat goes in contents.
  const payload = JSON.stringify({
    systemInstruction: {
      parts: [
        { text: SYSTEM_PROMPT },
        { text: `DATA (the user's current plan, as JSON; today is part of it):\n${snapshot}` },
      ],
    },
    contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
    // Gemini 2.5/3 models count hidden "thinking" tokens toward this limit, so it is generous.
    generationConfig: { maxOutputTokens: 4000, temperature: 0.4 },
  });

  let lastStatus = 0;
  let timedOut = false;
  for (const model of MODELS) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30_000);
    try {
      const r = await fetch(apiUrl(model), {
        method: 'POST',
        signal: ctl.signal,
        headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
        body: payload,
      });
      if (!r.ok) {
        lastStatus = r.status;
        console.error('assistant upstream', model, r.status);
        // Busy / unavailable / unknown model: try the next model. Anything else (bad key, bad request): stop.
        if ([404, 429, 500, 502, 503, 504].includes(r.status)) continue;
        break;
      }
      const out = await r.json();
      const parts: { text?: string; thought?: boolean }[] = out?.candidates?.[0]?.content?.parts ?? [];
      const reply = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('\n').trim();
      if (!reply) { console.error('assistant empty reply', model, out?.candidates?.[0]?.finishReason ?? out?.promptFeedback?.blockReason); continue; }
      // A plan proposal travels as a separate, validated field. The AI cannot save anything itself.
      const { text, proposal } = extractProposal(reply);
      if (!text && !proposal) continue;
      return json({ reply: text || 'Here is what I suggest. Review it and tap Apply if it looks right.', proposal });
    } catch (e) {
      timedOut = e instanceof Error && e.name === 'AbortError';
      console.error('assistant error', model, timedOut ? 'timeout' : 'network');
    } finally {
      clearTimeout(timer);
    }
  }

  if (lastStatus === 429 || lastStatus === 503) return json({ error: 'The free assistant is busy right now. Please try again in a minute.' }, 502);
  if (lastStatus === 400 || lastStatus === 401 || lastStatus === 403) return json({ error: 'The assistant is not set up correctly. Check GEMINI_API_KEY on the server.' }, 502);
  return json({ error: timedOut ? 'The assistant took too long. Please try again.' : 'The assistant could not answer right now.' }, 502);
}
