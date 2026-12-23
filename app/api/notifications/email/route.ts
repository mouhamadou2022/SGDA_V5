import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireAuth } from '@/lib/api/serverAuth';
import { lireParametreServeur } from '@/lib/services/serverAppSettings';
import { normaliserParametresNotifications, NOTIFICATION_SETTINGS_KEY } from '@/lib/preferences';
import {
  adresseExpeditriceEmail,
  choisirFournisseurEmail,
  destinatairesEmailEffectifs,
} from '@/lib/services/notificationProviders';
import {
  construireEmailHtml,
  construireEmailTexte,
  construireSalutationEmail,
  extraireCorpsEmail,
  nettoyerMessageEmail,
  resoudreMessageModele,
} from '@/lib/services/emailTemplate';
import { personnaliserMessageEmail } from '@/lib/services/emailPersonalization';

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
      const content = contentBrut.includes(',') && contentBrut.startsWith('data:')
        ? contentBrut.slice(contentBrut.indexOf(',') + 1)
        : contentBrut;
      return { filename, content };
    })
    .filter((a) => a.content.length > 0);
}

function lienEmailSur(valeur: unknown): string | null {
  if (typeof valeur !== 'string') return null;
  const v = valeur.trim();
  if (!v || !(/^https?:\/\//i.test(v) || v.startsWith('/'))) return null;
  const base = (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://sgda.anacim.sn').replace(/\/+$/, '');
  return v.startsWith('/') ? `${base}${v}` : v;
}

async function chargerProfilDestinataire(
  admin: SupabaseClient,
  email: string,
): Promise<{ prenom?: string; nom?: string; role?: string } | null> {
  try {
    const { data } = await admin
      .from('utilisateurs')
      .select('prenom, nom, role')
      .eq('email', email)
      .maybeSingle();
    if (data) return data as { prenom?: string; nom?: string; role?: string };
    const { data: parNotif } = await admin
      .from('utilisateurs')
      .select('prenom, nom, role')
      .eq('notification_email', email)
      .maybeSingle();
    return (parNotif as { prenom?: string; nom?: string; role?: string } | null) || null;
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth(request);
    if (!auth.ok) return auth.response;
    const body = await request.json() as {
      to?: unknown;
      subject?: unknown;
      message?: unknown;
      link?: unknown;
      attachments?: unknown;
      template?: unknown;
      data?: unknown;
      context?: unknown;
    };
    const { to, subject, message, link, attachments, template, data, context } = body;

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
    const sujetBase = typeof subject === 'string' && subject.trim() ? subject.trim() : 'Notification SGDA';
    const sujetFinal = prefixe && !sujetBase.startsWith(prefixe) ? `${prefixe} - ${sujetBase}` : sujetBase;

    // Résolution du corps : ancien format { template, data } ou { message }.
    const dataObj = data && typeof data === 'object' && !Array.isArray(data)
      ? data as Record<string, unknown>
      : {};
    const messageModele = resoudreMessageModele(
      typeof template === 'string' ? template : undefined,
      dataObj,
    );
    const messageBase = nettoyerMessageEmail(
      messageModele
      ?? message
      ?? (typeof dataObj.message === 'string' ? dataObj.message : '')
      ?? '',
    ) || `Vous avez une nouvelle notification concernant : ${sujetBase}.`;

    const profil = await chargerProfilDestinataire(auth.admin, destinataires[0]);
    const corpsBase = extraireCorpsEmail(messageBase) || messageBase;
    const salutation = construireSalutationEmail(profil?.prenom);

    // Personnalisation contextualisée par AERORISQ (best-effort, timeout court).
    const personnalise = await personnaliserMessageEmail(
      {
        sujet: sujetBase,
        message: corpsBase,
        prenom: profil?.prenom,
        role: profil?.role,
        contexte: {
          ...(typeof template === 'string' ? { modele: template } : {}),
          ...dataObj,
          ...(context && typeof context === 'object' && !Array.isArray(context)
            ? context as Record<string, unknown>
            : {}),
        },
      },
      {
        userId: auth.ctx.userId,
        userRole: auth.ctx.role,
        aerodromeId: auth.ctx.aerodromeId,
        signal: request.signal,
      },
    );
    const corpsFinal = personnalise.texte || corpsBase;
    const lienSur = lienEmailSur(link) || lienEmailSur(dataObj.lien);
    const signature = reglages.signature.trim() || null;

    const html = construireEmailHtml({
      sujet: sujetFinal,
      salutation,
      corps: corpsFinal,
      lien: lienSur,
      signaturePersonnalisee: signature,
      nomExpediteur: reglages.nomExpediteur,
      horodatage: new Date().toLocaleString('fr-FR'),
    });
    const text = construireEmailTexte({
      salutation,
      corps: corpsFinal,
      lien: lienSur,
      signaturePersonnalisee: signature,
    });

    const nomExpediteur = reglages.nomExpediteur.replace(/[<>\r\n]/g, '').trim() || 'SGDA ANACIM';
    const emailExpediteur = adresseExpeditriceEmail();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailExpediteur)) {
      return NextResponse.json({ success: false, error: 'Adresse expéditrice invalide (vérifiez EMAIL_FROM / EMAIL_DOMAIN)' }, { status: 400 });
    }
    const piecesJointes = normaliserPiecesJointes(attachments);

    console.log(`[Email] Envoi via ${fournisseur} à`, destinataires, '| Sujet:', sujetFinal, '| IA:', personnalise.source);

    if (fournisseur === 'brevo') {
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
      const bodyRep = await res.json().catch(() => ({})) as Record<string, unknown>;
      if (!res.ok) {
        const messageBrut = typeof bodyRep.message === 'string' ? bodyRep.message : `Erreur Brevo (${res.status})`;
        const codeBrut = typeof bodyRep.code === 'string' ? bodyRep.code : '';
        const aide = /not authorized|permission_denied|transactional\.email/i.test(`${messageBrut} ${codeBrut}`)
          ? ' Dans Brevo > SMTP & API > Clés API, autorisez « Emails transactionnels » (Tous) sur cette clé, ou régénérez la clé.'
          : /sender|from/i.test(messageBrut)
            ? ' Vérifiez que EMAIL_FROM correspond à une adresse expéditrice validée dans Brevo (Expéditeurs, domaine, IP).'
            : '';
        console.error('[Email] Erreur Brevo:', bodyRep);
        return NextResponse.json({ success: false, provider: 'brevo', error: messageBrut + aide, detail: bodyRep }, { status: 400 });
      }
      return NextResponse.json({
        success: true,
        provider: 'brevo',
        personalized: personnalise.source === 'ia',
        data: bodyRep,
      });
    }

    let ResendClient: { new(apiKey: string): { emails: { send: (payload: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }> } } } | undefined;
    try { ResendClient = (await import('resend')).Resend as never; } catch { /* not found */ }
    if (!ResendClient) {
      return NextResponse.json({ error: 'Service email indisponible' }, { status: 503 });
    }
    const resend = new ResendClient(process.env.RESEND_API_KEY || '');
    const { data: dataResend, error } = await resend.emails.send({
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
    console.log('[Email] Succès — ID:', (dataResend as { id?: string } | null)?.id);
    return NextResponse.json({
      success: true,
      provider: 'resend',
      personalized: personnalise.source === 'ia',
      data: dataResend,
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
