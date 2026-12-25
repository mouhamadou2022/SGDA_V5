// lib/reglementaire/preuveEC2.ts
// Génère une preuve documentaire imprimable/exportable des mises à jour
// documentaires du Kit Inspecteur (référence EC 2 OACI / procédure CARAS).
// Fonction pure : aucune dépendance React ni accès réseau.

import {
  extraireJournal,
  LIBELLES_ORIGINE_AMENDEMENT,
  partiesAmendeesAffichees,
  type MiseAJourReglementaire,
  type OrigineAmendement,
  type SuiviMiseAJourReglementaire,
} from './misesAJour'

export interface DocumentPreuve {
  id: string
  nom?: string
  version?: string
  type_document?: string
  fichier_nom?: string
  fichier_url?: string
  domaines?: string[]
}

export interface AerodromePreuve {
  id: string
  code_oaci?: string
  nom?: string
}

export interface UtilisateurPreuve {
  id: string
  nom?: string
  prenom?: string
  email?: string
}

export interface SourcePreuveEC2 {
  misesAJour: MiseAJourReglementaire[]
  documents: DocumentPreuve[]
  suivis: SuiviMiseAJourReglementaire[]
  aerodromes: AerodromePreuve[]
  utilisateurs: UtilisateurPreuve[]
  /** Date de génération (par défaut : maintenant). */
  genereeLe?: Date
}

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function dateLisible(v?: string | null): string {
  if (!v) return '—'
  const d = new Date(v)
  if (!Number.isFinite(d.getTime())) return esc(v)
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function nomUtilisateur(u: UtilisateurPreuve | undefined): string {
  if (!u) return '—'
  const complet = [u.prenom, u.nom].filter(Boolean).join(' ').trim()
  return complet || u.email || '—'
}

function nomAerodrome(a: AerodromePreuve | undefined): string {
  if (!a) return '—'
  return [a.code_oaci, a.nom].filter(Boolean).join(' — ') || a.id
}

/**
 * Construit le document HTML de preuve EC 2 OACI à partir des mises à jour
 * documentaires (y compris les entrées legacy avec parties amendées).
 */
export function construirePreuveEC2HTML(source: SourcePreuveEC2): string {
  const genereeLe = source.genereeLe || new Date()
  const docs = new Map(source.documents.map(d => [d.id, d]))
  const users = new Map(source.utilisateurs.map(u => [u.id, u]))
  const aeros = new Map(source.aerodromes.map(a => [a.id, a]))

  const lignes = source.misesAJour.map(u => {
    const doc = docs.get(u.document_id)
    const journal = extraireJournal(u)
    const parties = partiesAmendeesAffichees(u)
    const suivisU = source.suivis.filter(s => s.update_id === u.id)
    const appliques = suivisU.filter(s => s.statut === 'amendements_appliques').length
    const lus = suivisU.filter(s => s.statut === 'lu').length
    const cibles = u.shared_aerodrome_ids || []
    const diffusion = cibles.length > 0
      ? cibles.map(id => nomAerodrome(aeros.get(id))).join(', ')
      : 'Tous les exploitants ayant accès au document'
    const auteur = journal?.auteur_nom
      || nomUtilisateur(users.get(String(u.created_by || '')))
    const motif = journal?.motif || u.resume || '—'
    const origine = journal?.origine
      ? (LIBELLES_ORIGINE_AMENDEMENT[journal.origine as OrigineAmendement] || journal.origine)
      : '—'
    const refAmendement = [
      journal?.numero_amendement ? `N° ${journal.numero_amendement}` : '',
      journal?.reference ? `Réf. ${journal.reference}` : '',
    ].filter(Boolean).join(' — ') || '—'

    return `
      <article class="entree">
        <header>
          <h2>${esc(doc?.nom || journal?.document_nom || u.titre)}</h2>
          <span class="badge statut-${esc(u.statut)}">${esc(u.statut === 'archive' ? 'Archivée' : 'Publiée')}</span>
        </header>
        <table>
          <tbody>
            <tr><th>Document source</th><td>${esc(doc?.nom || journal?.document_nom || 'Document supprimé')}</td></tr>
            <tr><th>Version</th><td>${esc(u.version_precedente || '—')} → ${esc(u.version_nouvelle || '—')}</td></tr>
            <tr><th>Type d’opération</th><td>${journal ? 'Amendement / remplacement du document complet' : 'Mise à jour réglementaire (format historique)'}</td></tr>
            <tr><th>Origine (CARAS)</th><td>${esc(origine)}</td></tr>
            <tr><th>N° / référence</th><td>${esc(refAmendement)}</td></tr>
            <tr><th>Motif de l’amendement</th><td class="pre-wrap">${esc(motif)}</td></tr>
            <tr><th>Impact</th><td>${esc(u.impact)}</td></tr>
            <tr><th>Date de publication</th><td>${esc(dateLisible(u.date_publication))}</td></tr>
            <tr><th>Entrée en vigueur</th><td>${esc(dateLisible(journal?.date_entree_vigueur))}</td></tr>
            <tr><th>Date d’application</th><td>${esc(dateLisible(journal?.date_application))}</td></tr>
            <tr><th>Échéance de mise en conformité</th><td>${esc(u.echeance ? dateLisible(u.echeance) : '—')}</td></tr>
            <tr><th>CCEFOD / différences significatives</th><td class="pre-wrap">${esc(
              [journal?.ccefod ? 'Fichier CCEFOD renseigné' : '', journal?.differences_significatives || '']
                .filter(Boolean).join(' — ') || '—',
            )}</td></tr>
            <tr><th>Auteur</th><td>${esc(auteur)}</td></tr>
            <tr><th>Document complet publié</th><td>${esc(doc?.fichier_nom || journal?.fichier_nom || '—')}${doc?.fichier_url ? ` — <a href="${esc(doc.fichier_url)}">lien</a>` : ''}</td></tr>
            <tr><th>Diffusion exploitants</th><td>${esc(diffusion)}</td></tr>
            <tr><th>Suivi exploitants</th><td>${suivisU.length} suivi(s) — ${lus} lu(s), ${appliques} appliqué(s)${u.formation_requise ? ` — formation : ${esc(u.formation_titre || 'requise')}` : ''}</td></tr>
            ${!journal && parties.length > 0
              ? `<tr><th>Parties amendées (historique)</th><td class="pre-wrap">${esc(parties.map(p => `${p.reference ? `${p.reference} — ` : ''}${p.titre || ''} (${p.type}) : ${p.contenu}`).join('\n'))}</td></tr>`
              : ''}
          </tbody>
        </table>
      </article>`
  }).join('\n')

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>Preuve EC 2 OACI — Mises à jour documentaires ANACIM</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #111; margin: 2rem; line-height: 1.45; }
  h1 { font-size: 1.35rem; margin: 0 0 .25rem; }
  .meta { font-size: .85rem; color: #444; margin-bottom: 1.5rem; }
  .entree { border: 1px solid #ccc; border-radius: 6px; padding: 1rem; margin-bottom: 1rem; page-break-inside: avoid; }
  .entree header { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; margin-bottom: .5rem; }
  .entree h2 { font-size: 1rem; margin: 0; }
  .badge { font-size: .75rem; border: 1px solid #888; border-radius: 999px; padding: .1rem .5rem; }
  table { width: 100%; border-collapse: collapse; font-size: .82rem; }
  th { text-align: left; width: 32%; color: #444; font-weight: 600; padding: .25rem .5rem .25rem 0; vertical-align: top; }
  td { padding: .25rem 0; vertical-align: top; }
  tr + tr th, tr + tr td { border-top: 1px solid #eee; }
  .pre-wrap { white-space: pre-wrap; }
  @media print { body { margin: 1cm; } }
</style>
</head>
<body>
  <h1>ANACIM — Preuve de mise à jour documentaire (EC 2 OACI)</h1>
  <p class="meta">
    Référence procédure CARAS 5<sup>e</sup> édition (18/01/2019) — historique des amendements, versions publiées et diffusion exploitants.<br />
    Généré le ${esc(dateLisible(genereeLe.toISOString()))} — ${source.misesAJour.length} mise(s) à jour documentaire(s).
  </p>
  ${lignes || '<p>Aucune mise à jour documentaire enregistrée.</p>'}
</body>
</html>`
}

export function nomFichierPreuveEC2(genereeLe = new Date()): string {
  const y = genereeLe.getFullYear()
  const m = String(genereeLe.getMonth() + 1).padStart(2, '0')
  const d = String(genereeLe.getDate()).padStart(2, '0')
  return `preuve-ec2-mises-a-jour-anacim-${y}${m}${d}.html`
}
