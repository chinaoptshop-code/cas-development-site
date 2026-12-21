// GET /api/admin/lead-file?id=<24 hex> — файл заявки з вікна заявки (ПРОТОТИП 01.12.2026; functions/_leadfiles.js).
// Лише працівникам, що бачать цю заявку (ті самі права й видимість, що список CRM: visible() у crm.js); завжди вкладенням
// (fileResponse чату: attachment, nosniff, CSP sandbox, no-store) — файл не відкривається як сторінка сайту.
import { bad } from '../../_lib.js';
import { need } from '../../_roles.js';
import { FILE_RE, fileResponse } from '../../_chat.js';
import { visible } from './crm.js';

export async function onRequestGet({ request, env }) {
  const { x, error } = await need(request, env, ['leads.view_all', 'leads.view_assigned']);
  if (error) return error;
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!FILE_RE.test(id)) return bad('Файл не знайдено', 404);
  const f = await env.DB.prepare('SELECT * FROM lead_files WHERE id = ?').bind(id).first().catch(() => null);
  if (!f || !await visible(env, x, f.order_id)) return bad('Файл не знайдено', 404);
  return fileResponse(env, f);
}
