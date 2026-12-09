// Search for model files that exist on RunningHub (UNet / LoRA), for a computer with no ComfyUI. Read-only, costs no points.
// RunningHub allows about 20 searches a minute: the screen asks only on the button / Enter. The key never leaves this server.
import { load } from './store.mjs';

const TYPES = new Set(['UNET', 'LORA', 'CHECKPOINT', 'GGUF']);
export async function searchModels({ type, q = '', page = 1 }) {
  if (!TYPES.has(type)) throw new Error('모델 종류가 아닙니다.');
  const { apiKey } = load('runninghub');
  if (!apiKey) throw new Error('RunningHub API Key를 먼저 입력하세요.');
  let r;
  try {
    r = await fetch((process.env.AOS_RUNNINGHUB_URL || 'https://www.runninghub.ai') + '/openapi/v2/resource/list', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ resourceType: type, resourceName: String(q).trim(), current: Math.max(1, Number(page) || 1), size: 30 }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) { throw new Error(`RunningHub에 연결할 수 없습니다: ${e.cause?.code ?? e.message}`); }
  if (r.status === 429) throw new Error('검색이 너무 잦습니다. 1분 뒤에 다시 해 주세요.');
  if (!r.ok) throw new Error(`RunningHub 검색 실패 HTTP ${r.status}`);
  const d = await r.json();
  if (d.code !== 0) throw new Error(`RunningHub 검색 실패 ${d.code}: ${d.msg}`);
  const t = d.data ?? {};
  return { total: t.total ?? 0, hasNext: !!t.hasNext, items: (t.records ?? []).map((m) => ({ name: m.resourceName || m.nodeModelName || '', file: m.nodeModelName || '', base: m.versions?.[0]?.baseModel || '', words: m.versions?.[0]?.triggerWords || '', thumb: m.thumbnailUrl || m.posterUrl || '' })) };
}
