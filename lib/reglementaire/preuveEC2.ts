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
  compacterGraphiques,
  construireSectionAnalyseApprofondie,
  construireSectionGraphiques,
  graphiqueAnneau,
  graphiqueBarres,
} from '../documents/rapports/moteurRapport'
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
        type: 'paragraphe',
        texte: `Cette fiche retrace la mise à jour « ${doc?.nom || journal?.document_nom || u.titre || '—'} » classée ${ec} (${LIBELLES_ELEMENT_CRITIQUE_USOAP[ec]}). Elle précise la version remplacée (${u.version_precedente || '—'}) et la nouvelle version (${u.version_nouvelle || '—'}), le motif, l’origine CARAS, la diffusion aux exploitants et l’état du suivi.`,
      },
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

  const compterPreuve = (valeurs: string[]) => {
    const map = new Map<string, number>()
    for (const v of valeurs) map.set(v || '—', (map.get(v || '—') || 0) + 1)
    return [...map.entries()].map(([libelle, valeur]) => ({ libelle, valeur })).sort((a, b) => b.valeur - a.valeur)
  }
  const statutsSuivi = compterPreuve(source.suivis.map(s => s.statut || '—'))
  const statutsMaj = compterPreuve(updates.map(u => u.statut || '—'))
  const impactsMaj = compterPreuve(updates.map(u => u.impact || '—'))
  const graphiquesPreuve = compacterGraphiques([
    updates.length > 0
      ? graphiqueAnneau(
          'Classement des mises à jour par critère USOAP CMA',
          [
            { libelle: 'EC 2 — RAS', valeur: nbEc2, ton: 'info' as const },
            { libelle: 'EC 5 — Guides / procédures', valeur: nbEc5, ton: 'primary' as const },
          ].filter(x => x.valeur > 0).map(x => ({
            libelle: x.libelle,
            valeur: x.valeur,
            affichage: `${x.valeur} (${Math.round((x.valeur / Math.max(1, updates.length)) * 100)} %)`,
            ton: x.ton,
          })),
          {
            centre: { valeur: String(updates.length), libelle: 'Mises à jour' },
            max: updates.length,
            note: 'Source : journal des mises à jour du Kit Inspecteur — classement EC 2 / EC 5.',
          },
        )
      : null,
    statutsMaj.length > 0
      ? graphiqueBarres(
          'Mises à jour par statut',
          statutsMaj.map(x => ({
            libelle: x.libelle,
            valeur: x.valeur,
            affichage: `${x.valeur} mise(s) à jour`,
            ton: 'info' as const,
          })),
          { note: 'Source : journal des mises à jour du Kit Inspecteur.' },
        )
      : null,
    statutsSuivi.length > 0
      ? graphiqueBarres(
          'Suivi des exploitants par statut',
          statutsSuivi.map(x => ({
            libelle: x.libelle,
            valeur: x.valeur,
            affichage: `${x.valeur} suivi(s)`,
            ton: 'warning' as const,
          })),
          { note: 'Source : suivi des exploitants sur les mises à jour du Kit Inspecteur.' },
        )
      : null,
    impactsMaj.length > 0
      ? graphiqueBarres(
          'Répartition des mises à jour par niveau d’impact',
          impactsMaj.slice(0, 8).map(x => ({
            libelle: x.libelle,
            valeur: x.valeur,
            affichage: `${x.valeur} mise(s) à jour`,
            ton: 'primary' as const,
          })),
          { note: 'Source : journal des mises à jour du Kit Inspecteur — champ impact.' },
        )
      : null,
  ], 4)
  const sectionGraphiquesPreuve = construireSectionGraphiques(
    graphiquesPreuve,
    graphiquesPreuve.length > 0
      ? `Cette section présente ${graphiquesPreuve.length} graphique(s) construits à partir des données réelles du journal du Kit Inspecteur : classement des ${updates.length} mise(s) à jour entre EC 2 (RAS) et EC 5 (guides, procédures, processus), statuts des mises à jour, suivi des exploitants (${source.suivis.length} suivi(s)) et niveaux d’impact. Chaque valeur est exacte et provient directement des enregistrements.`
      : `Aucune donnée chiffrée de mise à jour n’est disponible pour construire des graphiques : le journal du Kit Inspecteur est vide ou ne comporte aucun suivi exploitable à la date de génération.`,
  )
  const nbSuivisAppliques = source.suivis.filter(s => s.statut === 'amendements_appliques').length
  const nbSuivisLus = source.suivis.filter(s => s.statut === 'lu').length
  const sectionAnalysePreuve = construireSectionAnalyseApprofondie({
    tendances: [
      `Le journal recense ${updates.length} mise(s) à jour documentaire(s) concernant ${new Set(updates.map(u => u.document_id)).size} document(s), dont ${updates.filter(u => u.statut === 'publie').length} publiée(s). Le classement USOAP CMA se répartit en ${nbEc2} entrée(s) EC 2 (RAS) et ${nbEc5} entrée(s) EC 5 (guides, procédures, processus).`,
      `Le suivi des exploitants compte ${source.suivis.length} enregistrement(s) : ${nbSuivisLus} lu(s) et ${nbSuivisAppliques} amendement(s) appliqué(s)${source.suivis.length > 0 ? `, soit un taux d’application de ${Math.round((nbSuivisAppliques / source.suivis.length) * 100)} %` : ''}.`,
    ],
    vigilances: [
      ...(updates.length === 0 ? ['Aucune mise à jour enregistrée : la preuve documentaire est vide à ce stade.'] : []),
      ...(source.suivis.length > 0 && nbSuivisAppliques < source.suivis.length
        ? [`${source.suivis.length - nbSuivisAppliques} suivi(s) d’exploitants ne sont pas encore au statut « amendements appliqués ».`]
        : []),
      ...(updates.some(u => u.statut !== 'publie') ? [`${updates.filter(u => u.statut !== 'publie').length} mise(s) à jour ne sont pas au statut publié : vérifier leur état avant soumission.`] : []),
      'La preuve documentaire reflète l’état du journal au moment de la génération ; les éléments manquants affaiblissent la démonstration USOAP.',
    ],
    orientations: [
      ...(updates.length > 0 ? ['Consolider les preuves publiées et joindre les fichiers complets des documents amendés.'] : []),
      ...(source.suivis.length > 0 && nbSuivisAppliques < source.suivis.length ? ['Relancer les exploitants n’ayant pas encore appliqué les amendements et tracer les relances.'] : []),
      'Faire viser la preuve par l’auteur du journal et l’autorité ANACIM avant archivage.',
    ],
  })
  const sectionsVueEnsemble: SectionRapportIA[] = [
    ...(sectionGraphiquesPreuve ? [sectionGraphiquesPreuve] : []),
    ...(sectionAnalysePreuve ? [sectionAnalysePreuve] : []),
  ]
  if (sectionsVueEnsemble.length > 0) sections.unshift(...sectionsVueEnsemble)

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
  extension: 'pdf' | 'docx' | 'csv' = 'pdf',
  genereeLe = new Date(),
): string {
  const y = genereeLe.getFullYear()
  const m = String(genereeLe.getMonth() + 1).padStart(2, '0')
  const d = String(genereeLe.getDate()).padStart(2, '0')
  return `preuve-usoap-mises-a-jour-anacim-${y}${m}${d}.${extension}`
}
