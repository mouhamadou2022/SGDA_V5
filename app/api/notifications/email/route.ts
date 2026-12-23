import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api/serverAuth';
import { lireParametreServeur } from '@/lib/services/serverAppSettings';
import { normaliserParametresNotifications, NOTIFICATION_SETTINGS_KEY } from '@/lib/preferences';

function echapperHtml(v: string): string {
  return v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request);
    if (!auth.ok) return auth.response;
    const { to, subject, message, link, attachments } = await request.json();

    const reglages = normaliserParametresNotifications(
      await lireParametreServeur(NOTIFICATION_SETTINGS_KEY),
    );
    if (!reglages.emailActif) {
      return NextResponse.json({ success: false, disabled: true, reason: 'Envoi des emails désactivé par l’administrateur' });
    }

    if (!process.env.RESEND_API_KEY) {
      return NextResponse.json({ success: false, reason: 'Email non configuré (pas de clé Resend)' });
    }

    const prefixe = reglages.prefixeSujet.trim();
    const sujetFinal = typeof subject === 'string'
      ? (prefixe && !subject.startsWith(prefixe) ? `${prefixe} - ${subject}` : subject)
      : subject;
    const signatureHtml = reglages.signature.trim()
      ? `<p style="margin-top:16px;color:#5f6c82;font-size:12px">${echapperHtml(reglages.signature.trim()).replace(/\n/g, '<br/>')}</p>`
      : '';
    const messageTexte = String(message ?? '');
    // Lien sûr uniquement : URL http(s) ou chemin interne commençant par /.
    const lienSur = typeof link === 'string' && (/^https?:\/\//i.test(link.trim()) || link.trim().startsWith('/'))
      ? link.trim()
      : null;

    const html = (lienSur
      ? `<p style="white-space:pre-line">${echapperHtml(messageTexte)}</p><p><a href="${echapperHtml(lienSur)}" style="display:inline-block;padding:10px 20px;background:#965f10;color:#ffffff;text-decoration:none;border-radius:8px">Voir les détails</a></p>`
      : `<p style="white-space:pre-line">${echapperHtml(messageTexte)}</p>`) + signatureHtml;
    const text = [
      messageTexte,
      lienSur ? `\n${lienSur}` : '',
      reglages.signature.trim() ? `\n${reglages.signature.trim()}` : '',
    ].join('');

    let ResendClient: { new(apiKey: string): { emails: { send: (payload: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> } } } | undefined
    try { ResendClient = (await import('resend')).Resend as never } catch { /* not found */ }
    if (!ResendClient) {
      return NextResponse.json({ error: 'Service email indisponible' }, { status: 503 });
    }
    const resend = new ResendClient(process.env.RESEND_API_KEY);

    console.log('[Email] Envoi à', to, '| Sujet:', subject)
    const { data, error } = await resend.emails.send({
      from: `${reglages.nomExpediteur.replace(/[<>\r\n]/g, '').trim() || 'SGDA ANACIM'} <notifications@${process.env.EMAIL_DOMAIN || process.env.NEXT_PUBLIC_EMAIL_DOMAIN || 'anacim.sn'}>`,
      to: Array.isArray(to) ? to : [to],
      subject: sujetFinal,
      html,
      text,
      ...(Array.isArray(attachments) && attachments.length > 0
        ? { attachments: attachments.map((a: { filename?: string; content?: string }) => ({
            filename: a.filename || 'document.pdf',
            content: a.content || '',
          })) }
        : {}),
    });

    if (error) {
      console.error('[Email] Erreur Resend:', error)
      const detail = error as { message?: string; name?: string; statusCode?: number }
      const message = typeof error === 'string'
        ? error
        : detail?.message || detail?.name || 'Erreur inconnue du service email'
      const aide = message.match(/only send testing emails|restricted to only send emails/i)
        ? ' La clé Resend est en mode test (sandbox) : elle ne peut envoyer qu\'à votre propre adresse. Pour envoyer aux inspecteurs, vérifiez un domaine sur https://resend.com/domains puis utilisez une clé de production et mettez à jour EMAIL_DOMAIN.'
        : message.match(/verify a domain/i)
          ? ' Le domaine de l\'expéditeur n\'est pas vérifié sur Resend. Ajoutez un domaine sur https://resend.com/domains et renseignez EMAIL_DOMAIN avec ce domaine.'
          : ''
      return NextResponse.json({ success: false, error: message + aide, detail: error }, { status: 400 });
    }
    console.log('[Email] Succès — ID:', (data as { id?: string } | null)?.id)
    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json({ error }, { status: 500 });
  }
}
