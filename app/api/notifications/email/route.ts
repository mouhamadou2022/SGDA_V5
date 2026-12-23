import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api/serverAuth';
import { lireParametreServeur } from '@/lib/services/serverAppSettings';
import { normaliserParametresNotifications, NOTIFICATION_SETTINGS_KEY } from '@/lib/preferences';
import {
  adresseExpeditriceEmail,
  choisirFournisseurEmail,
  destinatairesEmailEffectifs,
} from '@/lib/services/notificationProviders';

function echapperHtml(v: string): string {
  return v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

interface PieceJointeEmail {
  filename: string;
  content: string;
}

function normaliserPiecesJointes(raw: unknown): PieceJointeEmail[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((a) => {
      const item = (a || {}) as { filename?: unknown; content?: unknown };
      const filename = typeof item.filename === 'string' && item.filename.trim() ? item.filename.trim() : 'document.pdf';
      const contentBrut = typeof item.content === 'string' ? item.content.trim() : '';
      // Retire un éventuel préfixe data URL (data:application/pdf;base64,...)
      const content = contentBrut.includes(',') && contentBrut.startsWith('data:')
        ? contentBrut.slice(contentBrut.indexOf(',') + 1)
        : contentBrut;
      return { filename, content };
    })
    .filter((a) => a.content.length > 0);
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

    const fournisseur = choisirFournisseurEmail();
    if (!fournisseur) {
      return NextResponse.json({
        success: false,
        reason: 'Email non configuré. En test : RESEND_API_KEY + EMAIL_FROM=onboarding@resend.dev + EMAIL_TEST_TO=ton@email, ou BREVO_API_KEY + EMAIL_FROM=ton@email vérifié dans Brevo.',
      });
    }

    const destinataires = destinatairesEmailEffectifs(to);
    if (destinataires.length === 0) {
      return NextResponse.json({ success: false, error: 'Aucun destinataire email valide' }, { status: 400 });
    }

    const prefixe = reglages.prefixeSujet.trim();
    const sujetFinal = typeof subject === 'string'
      ? (prefixe && !subject.startsWith(prefixe) ? `${prefixe} - ${subject}` : subject)
      : String(subject || 'Notification SGDA');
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
    const nomExpediteur = reglages.nomExpediteur.replace(/[<>\r\n]/g, '').trim() || 'SGDA ANACIM';
    const emailExpediteur = adresseExpeditriceEmail();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailExpediteur)) {
      return NextResponse.json({ success: false, error: 'Adresse expéditrice invalide (vérifiez EMAIL_FROM / EMAIL_DOMAIN)' }, { status: 400 });
    }
    const piecesJointes = normaliserPiecesJointes(attachments);

    console.log(`[Email] Envoi via ${fournisseur} à`, destinataires, '| Sujet:', sujetFinal);

    if (fournisseur === 'brevo') {
      // Brevo (ex-Sendinblue) : offre gratuite 300 emails/jour, simple clé API.
      // L'expéditeur doit être une adresse vérifiée dans Brevo (aucun domaine requis).
      const payload: Record<string, unknown> = {
        sender: { name: nomExpediteur, email: emailExpediteur },
        to: destinataires.map((email) => ({ email })),
        subject: sujetFinal,
        htmlContent: html,
        textContent: text,
      };
      if (piecesJointes.length > 0) {
        payload.attachment = piecesJointes.map((a) => ({ name: a.filename, content: a.content }));
      }
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': process.env.BREVO_API_KEY || '',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({})) as Record<string, unknown>;
      if (!res.ok) {
        const messageBrut = typeof body.message === 'string' ? body.message : `Erreur Brevo (${res.status})`;
        const codeBrut = typeof body.code === 'string' ? body.code : '';
        const aide = /not authorized|permission_denied|transactional\.email/i.test(`${messageBrut} ${codeBrut}`)
          ? ' Dans Brevo > SMTP & API > Clés API, autorisez « Emails transactionnels » (Tous) sur cette clé, ou régénérez la clé.'
          : /sender|from/i.test(messageBrut)
            ? ' Vérifiez que EMAIL_FROM correspond à une adresse expéditrice validée dans Brevo (Expéditeurs, domaine, IP).'
            : '';
        console.error('[Email] Erreur Brevo:', body);
        return NextResponse.json({ success: false, provider: 'brevo', error: messageBrut + aide, detail: body }, { status: 400 });
      }
      return NextResponse.json({ success: true, provider: 'brevo', data: body });
    }

    // Resend (mode test possible sans domaine : from=onboarding@resend.dev,
    // destinataire = adresse du compte Resend ou EMAIL_TEST_TO).
    let ResendClient: { new(apiKey: string): { emails: { send: (payload: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> } } } | undefined;
    try { ResendClient = (await import('resend')).Resend as never; } catch { /* not found */ }
    if (!ResendClient) {
      return NextResponse.json({ error: 'Service email indisponible' }, { status: 503 });
    }
    const resend = new ResendClient(process.env.RESEND_API_KEY || '');
    const { data, error } = await resend.emails.send({
      from: `${nomExpediteur} <${emailExpediteur}>`,
      to: destinataires,
      subject: sujetFinal,
      html,
      text,
      ...(piecesJointes.length > 0
        ? { attachments: piecesJointes.map((a) => ({ filename: a.filename, content: a.content })) }
        : {}),
    });

    if (error) {
      console.error('[Email] Erreur Resend:', error);
      const detail = error as { message?: string; name?: string; statusCode?: number };
      const messageErreur = typeof error === 'string'
        ? error
        : detail?.message || detail?.name || 'Erreur inconnue du service email';
      const aide = messageErreur.match(/only send testing emails|restricted to only send emails/i)
        ? ' La clé Resend est en mode test (sandbox) : elle ne peut envoyer qu\'à votre propre adresse. Utilisez EMAIL_FROM=onboarding@resend.dev et EMAIL_TEST_TO=votre@email, ou passez à Brevo (gratuit, adresse vérifiée) / un domaine Resend.'
        : messageErreur.match(/verify a domain/i)
          ? ' Le domaine de l\'expéditeur n\'est pas vérifié sur Resend. Renseignez EMAIL_FROM avec une adresse vérifiée, ou utilisez Brevo.'
          : '';
      return NextResponse.json({ success: false, provider: 'resend', error: messageErreur + aide, detail: error }, { status: 400 });
    }
    console.log('[Email] Succès — ID:', (data as { id?: string } | null)?.id);
    return NextResponse.json({ success: true, provider: 'resend', data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
