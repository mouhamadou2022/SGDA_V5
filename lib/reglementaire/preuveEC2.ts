// lib/reglementaire/preuveEC2.ts
// Construit la preuve documentaire des mises à jour du Kit Inspecteur (EC 2
// OACI / procédure CARAS) sous forme de rapport normalisé, rendu par le MOTEUR
// PARTAGÉ DES RAPPORTS ANACIM (PDF et Word, avec bloc Signatures).
// Fonction pure : aucune dépendance React ni accès réseau.

import type {
  BlocRapportIA,
  RapportIANormalise,
  SectionRapportIA,
} from '../documents/rapports/modele'
import {
  extraireJournal,
  LIBELLES_ORIGINE_AMENDEMENT,
  partiesAmendeesAffichees,
  type MiseAJourReglementaire,
  type OrigineAmendement,
  type SuiviMiseAJourReglementaire,
} from './misesAJour'
import {
  classerElementCritiqueDocument,
  LIBELLES_ELEMENT_CRITIQUE_USOAP,
  RUBRIQUE_PREUVE_PAR_EC,
  type ElementCritiqueUsoap,
} from './elementsCritiques'

export interface DocumentPreuve {
  id: string
  nom?: string
  version?: string
  type_document?: string
  type_document_oaci?: string | null
  reference_base?: string | null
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

function dateLisible(v?: string | null): string {
  if (!v) return '—'
  const d = new Date(v)
  if (!Number.isFinite(d.getTime())) return String(v)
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
 * Construit le rapport normalisé de preuve documentaire USOAP CMA (EC 2 / EC 5).
 * Le rendu final
 * (page de garde, en-tête ANACIM, pagination, signatures) est délégué au
 * moteur partagé `rendreRapportPdf` / `rendreRapportWord`.
 */
export function construireRapportPreuveEC2(source: SourcePreuveEC2): RapportIANormalise {
  const genereeLe = source.genereeLe || new Date()
  const docs = new Map(source.documents.map(d => [d.id, d]))
  const users = new Map(source.utilisateurs.map(u => [u.id, u]))
  const aeros = new Map(source.aerodromes.map(a => [a.id, a]))
  const updates = source.misesAJour || []

  const elementCritiqueDe = (u: MiseAJourReglementaire, doc: DocumentPreuve | undefined, journal: ReturnType<typeof extraireJournal>): ElementCritiqueUsoap => {
    if (journal?.element_critique) return journal.element_critique
    return classerElementCritiqueDocument({
      type_document: doc?.type_document || journal?.document_type,
      type_document_oaci: doc?.type_document_oaci,
      nom: doc?.nom || journal?.document_nom,
      reference_base: doc?.reference_base,
    })
  }

  let nbEc2 = 0
  let nbEc5 = 0
  const lignesSynthese: string[] = [
    'Procédure de référence : élaboration, approbation et amendement des RAS et documents associés (CARAS, 5e édition, 18/01/2019).',
    'Classement USOAP CMA : EC 2 pour les règlements aéronautiques du Sénégal (RAS) et EC 5 pour les guides, procédures et processus.',
    'Chaque entrée retrace le remplacement du document complet : versions, motif, origine, références, dates, auteur, diffusion et suivi exploitants.',
    'Les anciennes entrées avec parties amendées sont conservées pour la continuité de l’historique.',
  ]

  const sections: SectionRapportIA[] = []
  for (let i = 0; i < updates.length; i++) {
    const u = updates[i]
    const doc = docs.get(u.document_id)
    const journal = extraireJournal(u)
    const ec = elementCritiqueDe(u, doc, journal)
    if (ec === 'EC-2') nbEc2 += 1
    else nbEc5 += 1
    const rubrique = RUBRIQUE_PREUVE_PAR_EC[ec]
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
    const documentComplet = [
      doc?.fichier_nom || journal?.fichier_nom || '—',
      doc?.fichier_url ? `Lien : ${doc.fichier_url}` : '',
    ].filter(Boolean).join(' — ')

    const lignes: string[][] = [
      ['Document source', doc?.nom || journal?.document_nom || 'Document supprimé'],
      ['Critère USOAP CMA (EC)', `${ec} — ${LIBELLES_ELEMENT_CRITIQUE_USOAP[ec]}`],
      ['Rubrique de preuve suggérée', `${rubrique.code} — ${rubrique.libelle}`],
      ['Version', `${u.version_precedente || '—'} → ${u.version_nouvelle || '—'}`],
      ['Type d’opération', journal ? 'Amendement / remplacement du document complet' : 'Mise à jour réglementaire (format historique)'],
      ['Origine (CARAS)', origine],
      ['N° / référence', refAmendement],
      ['Motif de l’amendement', motif],
      ['Impact', u.impact],
      ['Date de publication', dateLisible(u.date_publication)],
      ['Entrée en vigueur', dateLisible(journal?.date_entree_vigueur)],
      ['Date d’application', dateLisible(journal?.date_application)],
      ['Échéance de mise en conformité', u.echeance ? dateLisible(u.echeance) : '—'],
      ['CCEFOD / différences significatives', [
        journal?.ccefod ? 'Fichier CCEFOD renseigné' : '',
        journal?.differences_significatives || '',
      ].filter(Boolean).join(' — ') || '—'],
      ['Auteur', auteur],
      ['Document complet publié', documentComplet],
      ['Diffusion exploitants', diffusion],
      ['Suivi exploitants', `${suivisU.length} suivi(s) — ${lus} lu(s), ${appliques} appliqué(s)${u.formation_requise ? ` — formation : ${u.formation_titre || 'requise'}` : ''}`],
    ]
    if (!journal && parties.length > 0) {
      lignes.push([
        'Parties amendées (historique)',
        parties.map(p => `${p.reference ? `${p.reference} — ` : ''}${p.titre || ''} (${p.type}) : ${p.contenu}`).join('\n'),
      ])
    }

    const blocs: BlocRapportIA[] = [
      {
        type: 'tableau',
        entetes: ['Élément de traçabilité', 'Valeur'],
        lignes,
        largeurs: [30, 70],
      },
    ]
    sections.push({
      titre: `${i + 1}. [${ec}] ${doc?.nom || journal?.document_nom || u.titre}`,
      blocs,
    })
  }

  if (sections.length === 0) {
    sections.push({
      titre: 'Historique des mises à jour documentaires',
      blocs: [{
        type: 'paragraphe',
        texte: 'Aucune mise à jour documentaire n’est enregistrée dans le journal du Kit Inspecteur.',
      }],
    })
  }

  const nbPublies = updates.filter(u => u.statut === 'publie').length
  const nbDocuments = new Set(updates.map(u => u.document_id)).size
  const nbAppliques = source.suivis.filter(s => s.statut === 'amendements_appliques').length

  // Signataires : auteur le plus récent du journal (si connu) + autorité ANACIM.
  const auteurPrincipal = (() => {
    for (const u of updates) {
      const journal = extraireJournal(u)
      if (journal?.auteur_nom) return journal.auteur_nom
      const auteur = users.get(String(u.created_by || ''))
      const nom = nomUtilisateur(auteur)
      if (nom !== '—') return nom
    }
    return ''
  })()
  const signatures: Array<{ nom: string; fonction?: string }> = [
    ...(auteurPrincipal ? [{ nom: auteurPrincipal, fonction: 'Inspecteur / Gestionnaire du Kit Inspecteur — ANACIM' }] : []),
    { nom: 'Directeur général ANACIM', fonction: 'Autorité de l’aviation civile — ANACIM' },
  ]

  const dateCompacte = `${genereeLe.getFullYear()}${String(genereeLe.getMonth() + 1).padStart(2, '0')}${String(genereeLe.getDate()).padStart(2, '0')}`

  return {
    meta: {
      titre: 'PREUVE DOCUMENTAIRE USOAP CMA — MISE À JOUR DU KIT INSPECTEUR',
      sousTitre: 'Journal des amendements classés EC 2 (RAS) et EC 5 (guides, procédures, processus)',
      reference: `USOAP-${dateCompacte}`,
      date: genereeLe.toLocaleDateString('fr-FR'),
      module: 'Kit Inspecteur',
      mandataire: 'Directeur général ANACIM',
      fonctionMandataire: 'Directeur général — ANACIM',
      confidentialite: 'Document de preuve — ANACIM',
    },
    resume: [
      {
        type: 'paragraphe',
        texte: `Cette preuve documentaire recense ${updates.length} mise(s) à jour documentaire(s) du Kit Inspecteur (${nbPublies} publiée(s), ${nbDocuments} document(s) concerné(s)), avec leur traçabilité complète au titre de la procédure CARAS. Elle est classée pour la collecte de preuves USOAP CMA : ${nbEc2} entrée(s) EC 2 (RAS) et ${nbEc5} entrée(s) EC 5 (guides, procédures, processus).`,
      },
      {
        type: 'kpis',
        items: [
          { valeur: String(updates.length), libelle: 'Mises à jour', ton: 'primary' },
          { valeur: String(nbEc2), libelle: 'EC 2 — RAS', ton: 'info' },
          { valeur: String(nbEc5), libelle: 'EC 5 — Guides / procédures', ton: 'info' },
          { valeur: String(nbDocuments), libelle: 'Documents amendés', ton: 'success' },
          { valeur: String(nbAppliques), libelle: 'Amendements appliqués', ton: 'success' },
        ],
      },
      {
        type: 'puces',
        items: lignesSynthese,
      },
    ],
    sections,
    annexes: [
      {
        titre: 'Signatures',
        blocs: [{ type: 'signatures', items: signatures }],
      },
    ],
  }
}

export function nomFichierPreuveEC2(
  extension: 'pdf' | 'docx' = 'pdf',
  genereeLe = new Date(),
): string {
  const y = genereeLe.getFullYear()
  const m = String(genereeLe.getMonth() + 1).padStart(2, '0')
  const d = String(genereeLe.getDate()).padStart(2, '0')
  return `preuve-usoap-mises-a-jour-anacim-${y}${m}${d}.${extension}`
}
