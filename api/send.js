// Envia o relatório do Diagnóstico Full Sales por e-mail (Resend).
// Variáveis de ambiente no Vercel:
//   RESEND_API_KEY  (obrigatória) chave da conta Resend
//   MAIL_FROM       (obrigatória) ex.: "Full Sales System <diagnostico@fullsalessystem.com>"
//   LEAD_EMAIL      (opcional)    recebe uma cópia oculta de cada diagnóstico enviado

const hits = new Map();
const LIMIT = 5;              // envios por IP
const WINDOW = 60 * 60 * 1000; // por hora

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });

  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) return res.status(500).json({ error: 'Envio de e-mail não configurado' });

  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'anon';
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW);
  if (list.length >= LIMIT) return res.status(429).json({ error: 'Muitos envios. Tente mais tarde.' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const to = String(body.to || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to) || to.length > 200) return res.status(400).json({ error: 'E-mail inválido' });

  const pdf = String(body.pdf || '');
  const buf = Buffer.from(pdf, 'base64');
  if (!buf.length || buf.length > 3 * 1024 * 1024 || buf.subarray(0, 4).toString() !== '%PDF') {
    return res.status(400).json({ error: 'Relatório inválido' });
  }

  const empresa = String(body.empresa || '').slice(0, 120);
  const nicho = String(body.nicho || '').slice(0, 120);
  const fat = Number(body.faturamento) || 0;
  const resumo = String(body.resumo || '').slice(0, 4000);
  const fileName = ('Diagnostico Full Sales' + (empresa ? ' - ' + empresa.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 60) : '') + '.pdf');

  const html = `<!doctype html><html><body style="margin:0;background:#f4f1f1;font-family:Arial,Helvetica,sans-serif;color:#1a1416">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
  <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden">
    <tr><td style="background:#0b0709;padding:22px 28px;border-bottom:4px solid #e8302f;color:#fff;font-size:14px;letter-spacing:3px">SISTEMA <b style="letter-spacing:1px">FULL SALES</b></td></tr>
    <tr><td style="padding:28px">
      <h1 style="margin:0 0 12px;font-size:22px">Seu diagnóstico de maturidade comercial</h1>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.5">${empresa ? 'Olá, <b>' + esc(empresa) + '</b>! ' : ''}O relatório completo do seu diagnóstico está em anexo, em PDF.</p>
      <pre style="white-space:pre-wrap;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;background:#faf6f6;border-left:4px solid #e8302f;padding:14px 16px;margin:0 0 18px">${esc(resumo)}</pre>
      <p style="margin:0;font-size:13px;color:#6e6466">Os valores de perda são uma estimativa do método Full Sales a partir das suas respostas.</p>
    </td></tr>
  </table></td></tr></table></body></html>`;

  const payload = {
    from,
    to: [to],
    subject: 'Seu Diagnóstico Sistema Full Sales' + (empresa ? ' – ' + empresa : ''),
    html,
    attachments: [{ filename: fileName, content: pdf }],
  };
  if (process.env.LEAD_EMAIL) {
    payload.bcc = [process.env.LEAD_EMAIL];
    payload.headers = { 'X-Diagnostico': `${empresa} | ${nicho} | ${fat}` };
  }

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!r.ok) {
      const t = await r.text();
      console.error('Resend error', r.status, t);
      return res.status(502).json({ error: 'Falha ao enviar o e-mail' });
    }
    list.push(now);
    hits.set(ip, list);
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: 'Falha ao enviar o e-mail' });
  }
};
