// lib/services/emailTemplate.ts
// Gabarits et rendu HTML/Texte des emails SGDA.
// Fonctions pures (testables) : résolution des anciens appels template/data,
// nettoyage, personnalisation et enveloppe visuelle signée SGDA + AERORISQ.

export interface EmailModeleData {
  [cle: string]: unknown
}

function texte(valeur: unknown): string {
  if (valeur == null) return ''
  if (typeof valeur === 'string' || typeof valeur === 'number' || typeof valeur === 'boolean') {
    return String(valeur).trim()
  }
  return ''
}

export function echapperHtmlEmail(valeur: unknown): string {
  return String(valeur ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c] || c))
}

/** Convertit un éventuel HTML hérité en texte lisible. */
export function htmlVersTexteEmail(html: string): string {
  return String(html ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Résout les anciens appels `{ template, data }` utilisés par plusieurs slices.
 * Retourne null si le modèle est inconnu (le routeur utilisera alors `message`).
 */
export function resoudreMessageModele(template: string | undefined | null, data: EmailModeleData | undefined | null): string | null {
  const nom = texte(template).toLowerCase()
  if (!nom) return null
  const d = data && typeof data === 'object' ? data : {}
  const reference = texte(d.reference) || 'concerné'
  const aerodrome = texte(d.aerodrome)
  const surAerodrome = aerodrome ? ` — ${aerodrome}` : ''
  const libelle = texte(d.libelle)
  const niveau = texte(d.niveau)
  const delai = texte(d.delai)
  const evenement = texte(d.evenement)
  const commentaire = texte(d.commentaire) || texte(d.motif)

  switch (nom) {
    case 'pac-soumis':
      return `Un Plan d'Action Corrective (PAC) a été soumis pour l'écart ${reference}${surAerodrome}. Merci de procéder à son évaluation dans les délais prévus.`
    case 'pac-accepte':
      return `Votre Plan d'Action Corrective pour l'écart ${reference} a été accepté.${commentaire ? ` Commentaire : ${commentaire}` : ''} Les délais convenus sont à respecter.`
    case 'pac-refuse':
      return `Votre Plan d'Action Corrective pour l'écart ${reference} a été refusé.${commentaire ? ` Motif : ${commentaire}` : ''} Merci de soumettre une version révisée.`
    case 'ecart-evenement':
      return `Un écart ${reference} a été créé à la suite de l'événement ${evenement || 'signalé'}${surAerodrome}.${libelle ? ` Objet : ${libelle}.` : ''}${niveau ? ` Niveau de risque : ${niveau}.` : ''} Un PAC sera requis après évaluation.`
    case 'ecart-pac-requis':
      return `Un écart ${reference} a été détecté${surAerodrome}.${libelle ? ` Objet : ${libelle}.` : ''}${niveau ? ` Niveau de risque : ${niveau}.` : ''} Merci de soumettre un PAC${delai ? ` avant le ${delai}` : ' dans les délais prévus'}.`
    case 'dossier-assigne': {
      const titre = texte(d.titre)
      const dateLimite = texte(d.date_limite)
      return `Un dossier vous a été attribué : ${reference}${titre ? ` — ${titre}` : ''}.${dateLimite ? ` Échéance : ${dateLimite}.` : ''} Merci d'en accuser réception puis de le traiter.`
    }
    case 'dossier-rappel': {
      const titre = texte(d.titre)
      const dateLimite = texte(d.date_limite)
      const jours = texte(d.jours)
      if (texte(d.retard) === 'true' || d.retard === true) {
        return `Le dossier ${reference}${titre ? ` — ${titre}` : ''} a dépassé son échéance${dateLimite ? ` du ${dateLimite}` : ''}. Merci de le traiter ou de signaler un blocage.`
      }
      return `Rappel : le dossier ${reference}${titre ? ` — ${titre}` : ''} arrive à échéance${jours ? ` dans ${jours} jour(s)` : ''}${dateLimite ? ` (${dateLimite})` : ''}. Merci de planifier son traitement.`
    }
    case 'evenement-assigne': {
      const type = texte(d.type)
      const gravite = texte(d.gravite)
      return `Un événement de sécurité vous a été assigné : ${reference || 'événement'}${type ? ` — ${type}` : ''}${gravite ? ` (gravité ${gravite})` : ''}${surAerodrome}. Merci de l'analyser et de poursuivre l'instruction.`
    }
    case 'surveillance-rappel': {
      const code = texte(d.code_oaci)
      const type = texte(d.type) || 'surveillance'
      const date = texte(d.date_debut)
      const jours = texte(d.jours)
      return `Rappel : la surveillance ${type}${code ? ` de ${code}` : ''} est prévue le ${date || 'prochainement'}${jours ? ` (dans ${jours} jour(s))` : ''}. Merci de confirmer votre disponibilité et de préparer votre mission.`
    }
    case 'ecart-rappel': {
      const date = texte(d.date)
      const jours = texte(d.jours)
      return `Rappel : l'écart ${reference}${libelle ? ` — ${libelle}` : ''} arrive à échéance${jours ? ` dans ${jours} jour(s)` : ''}${date ? ` (${date})` : ''}. Merci de préparer les actions attendues (PAC / preuves).`
    }
    case 'ecart-retard': {
      const date = texte(d.date)
      return `L'écart ${reference}${libelle ? ` — ${libelle}` : ''} a dépassé son échéance${date ? ` du ${date}` : ''}. Une action immédiate est requise.`
    }
    case 'echeance-inspecteur': {
      const action = texte(d.action) || 'traiter le dossier'
      const date = texte(d.date)
      const jours = texte(d.jours)
      return `Rappel : ${action} pour l'écart ${reference}${date ? ` avant le ${date}` : ''}${jours ? ` (J-${jours})` : ''}.`
    }
    case 'recovery-password':
      return `Vous avez demandé à réinitialiser votre mot de passe SGDA. Cliquez sur le bouton ci-dessous pour définir un nouveau mot de passe. Ce lien est personnel, à usage unique et limité dans le temps. Si vous n'êtes pas à l'origine de cette demande, ignorez cet email.`
    case 'recovery-identifier': {
      const identifiant = texte(d.identifiant) || texte(d.email)
      return `Votre identifiant de connexion SGDA est : ${identifiant || 'non renseigné'}. Utilisez-le avec votre mot de passe pour vous connecter. Si vous n'êtes pas à l'origine de cette demande, contactez l'administrateur SGDA.`
    }
    default:
      return null
  }
}

/** Nettoie un message (HTML éventuel, signature historique, lignes vides). */
export function nettoyerMessageEmail(message: unknown): string {
  let m = String(message ?? '')
  if (/<[a-z][\s\S]*>/i.test(m)) m = htmlVersTexteEmail(m)
  m = m.replace(/\r\n/g, '\n').trim()
  // Retire les signatures génériques ajoutées par les anciens appelants :
  // l'enveloppe SGDA/AERORISQ est désormais ajoutée par le routeur.
  m = m.replace(/\n*\s*Cordialement,\s*\n?\s*ANACIM\s*-\s*SGDA\s*$/i, '').trim()
  m = m.replace(/\n*\s*Cordialement,\s*\n?\s*ANACIM\s*$/i, '').trim()
  return m
}

/** Sépare la formule d'appel du corps pour éviter les doublons. */
export function extraireCorpsEmail(message: string): string {
  const lignes = String(message ?? '').split('\n')
  if (lignes.length > 0 && /^bonjour\b/i.test(lignes[0].trim())) {
    lignes.shift()
    while (lignes.length > 0 && !lignes[0].trim()) lignes.shift()
  }
  return lignes.join('\n').trim()
}

export function construireSalutationEmail(prenom?: string | null): string {
  const p = texte(prenom)
  return p ? `Bonjour ${p},` : 'Bonjour,'
}

export function construirePromptPersonnalisationEmail(args: {
  sujet: string
  message: string
  prenom?: string | null
  role?: string | null
  contexte?: Record<string, unknown>
}): string {
  const contexte = args.contexte && Object.keys(args.contexte).length > 0
    ? `\nContexte structuré (à utiliser sans inventer) : ${JSON.stringify(args.contexte).slice(0, 1800)}`
    : ''
  return [
    `Tu es AERORISQ, assistant institutionnel de l'ANACIM (Agence Nationale de l'Aviation Civile du Sénégal) pour le SGDA.`,
    `Réécris le corps de cet email de notification en français, ton professionnel, courtois et précis, en 2 à 4 phrases maximum (600 caractères max).`,
    `Règles strictes :`,
    `- Ne rien inventer : conserve uniquement les faits, références, dates et actions présents dans le message et le contexte.`,
    `- Ne mets ni formule d'appel (pas de « Bonjour ... »), ni objet, ni signature, ni markdown, ni HTML.`,
    `- Garde l'action attendue clairement formulée (ex. évaluer le PAC, déposer les preuves, consulter le portail).`,
    `- Retourne uniquement le texte du message.`,
    ``,
    `Destinataire : ${args.prenom || 'non renseigné'}${args.role ? ` (${args.role})` : ''}`,
    `Objet : ${args.sujet}`,
    `Message initial : ${args.message}${contexte}`,
  ].join('\n')
}

function urlPubliqueEmail(baseUrl?: string | null): string {
  const fourni = texte(baseUrl)
  if (/^https?:\/\//i.test(fourni)) return fourni.replace(/\/+$/, '')
  const env = typeof process !== 'undefined' ? process.env : undefined
  return (env?.NEXT_PUBLIC_SITE_URL || env?.NEXT_PUBLIC_APP_URL || 'https://sgda-v5.vercel.app').replace(/\/+$/, '')
}

export function construireEmailHtml(args: {
  sujet: string
  salutation: string
  corps: string
  lien?: string | null
  signaturePersonnalisee?: string | null
  nomExpediteur?: string | null
  horodatage?: string
  baseUrl?: string | null
}): string {
  const nom = texte(args.nomExpediteur) || 'SGDA ANACIM'
  const sujet = echapperHtmlEmail(args.sujet)
  const salutation = echapperHtmlEmail(args.salutation)
  const corps = echapperHtmlEmail(args.corps).replace(/\n/g, '<br/>')
  const base = urlPubliqueEmail(args.baseUrl)
  const logoDark = `${base}/logo-aerorisq-dark.png`
  const logoClair = `${base}/logo-aerorisq.png`
  const lien = typeof args.lien === 'string' && (/^https?:\/\//i.test(args.lien.trim()) || args.lien.trim().startsWith('/'))
    ? args.lien.trim()
    : null
  const lienHtml = lien
    ? `<p style="margin:22px 0 6px"><a href="${echapperHtmlEmail(lien)}" style="display:inline-block;padding:11px 20px;background:#965f10;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:14px">Ouvrir dans SGDA</a></p>`
    : ''
  const signaturePerso = texte(args.signaturePersonnalisee)
    ? `<div style="margin-top:18px;padding-top:14px;border-top:1px solid #e5e7eb;color:#374151;font-size:13px;line-height:1.55">${echapperHtmlEmail(args.signaturePersonnalisee).replace(/\n/g, '<br/>')}</div>`
    : ''
  const date = texte(args.horodatage)

  return `<!doctype html>
<html lang="fr">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${sujet}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#0d1726">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f3f4f6;padding:24px 12px">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:640px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden">
          <tr>
            <td style="background:#0c192b;padding:20px 24px;border-bottom:4px solid #f2a33c">
              <img src="${echapperHtmlEmail(logoDark)}" width="210" height="45" alt="AERORISQ IA — SGDA · ANACIM" style="display:block;border:0;outline:none;text-decoration:none;width:210px;height:45px"/>
              <div style="margin-top:8px;color:#cbd5e1;font-size:12px">Système de Gestion des Aérodromes · Notification officielle</div>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 24px 22px">
              <h1 style="margin:0 0 16px;font-size:19px;line-height:1.3;color:#0d1726">${sujet}</h1>
              <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#111827">${salutation}</p>
              <p style="margin:0;font-size:15px;line-height:1.65;color:#1f2937">${corps}</p>
              ${lienHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 24px 22px;background:#fafafa;border-top:1px solid #e5e7eb">
              ${signaturePerso}
              <div style="margin-top:${signaturePerso ? '16px' : '0'}">
                <img src="${echapperHtmlEmail(logoClair)}" width="190" height="41" alt="AERORISQ IA — SGDA · ANACIM" style="display:block;border:0;outline:none;text-decoration:none;width:190px;height:41px;margin-bottom:10px"/>
                <div style="font-size:13px;line-height:1.55;color:#374151">
                  <strong style="color:#0d1726">SGDA — ANACIM</strong><br/>
                  Système de Gestion des Aérodromes<br/>
                  <span style="color:#6b7280">Propulsé par <strong style="color:#965f10">AERORISQ</strong> — IA décisionnelle</span>
                </div>
              </div>
              <div style="margin-top:14px;padding-top:10px;border-top:1px solid #e5e7eb;color:#6b7280;font-size:11px;line-height:1.5">
                Email envoyé par ${echapperHtmlEmail(nom)}${date ? ` le ${echapperHtmlEmail(date)}` : ''} — message automatique, merci de ne pas répondre directement.
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export function construireEmailTexte(args: {
  salutation: string
  corps: string
  lien?: string | null
  signaturePersonnalisee?: string | null
}): string {
  const signaturePerso = texte(args.signaturePersonnalisee)
  return [
    args.salutation,
    '',
    args.corps,
    args.lien ? `\nOuvrir dans SGDA : ${args.lien}` : '',
    signaturePerso ? `\n${signaturePerso}` : '',
    '\n— AERORISQ IA · SGDA / ANACIM\nSystème de Gestion des Aérodromes\nPropulsé par AERORISQ — IA décisionnelle',
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
