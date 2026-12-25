// lib/reglementaire/collectePreuveUsoap.ts
// Construit les métadonnées et payloads de collecte automatique d'une preuve
// USOAP CMA depuis un amendement documentaire du Kit Inspecteur.
// Fonctions pures : la génération PDF et les appels API sont dans le service.

import {
  classerElementCritiqueDocument,
  LIBELLES_ELEMENT_CRITIQUE_USOAP,
  RUBRIQUE_PREUVE_PAR_EC,
  type ElementCritiqueUsoap,
} from './elementsCritiques'

export interface AmendementPreuveUsoap {
  documentId: string
  nomDocument: string
  typeDocument?: string | null
  typeDocumentOaci?: string | null
  referenceBase?: string | null
  versionPrecedente?: string | null
  versionNouvelle: string
  motif: string
  datePreuve?: string | null
  numeroAmendement?: string | null
  referenceAmendement?: string | null
  miseAJourId?: string | null
  fichierNom?: string | null
  auteurNom?: string | null
}

export interface MetaCollectePreuveUsoap {
  elementCritique: ElementCritiqueUsoap
  rubrique: { code: string; libelle: string }
  titreDocument: string
  referenceDocument: string
  descriptionDocument: string
  extraitTexte: string
  localisationTexte: string
  localisationJsonb: Record<string, unknown>
  datePreuve: string
}

function dateIsoJour(valeur?: string | null): string {
  if (valeur && /^\d{4}-\d{2}-\d{2}/.test(valeur)) return valeur.slice(0, 10)
  const d = valeur ? new Date(valeur) : new Date()
  if (Number.isFinite(d.getTime())) return d.toISOString().slice(0, 10)
  return new Date().toISOString().slice(0, 10)
}

export function construireMetaPreuveUsoap(amendement: AmendementPreuveUsoap): MetaCollectePreuveUsoap {
  const ec = classerElementCritiqueDocument({
    type_document: amendement.typeDocument,
    type_document_oaci: amendement.typeDocumentOaci,
    nom: amendement.nomDocument,
    reference_base: amendement.referenceBase,
  })
  const rubrique = RUBRIQUE_PREUVE_PAR_EC[ec]
  const libelleEc = LIBELLES_ELEMENT_CRITIQUE_USOAP[ec]
  const version = `${amendement.versionPrecedente || '—'} → ${amendement.versionNouvelle}`
  const fichier = amendement.fichierNom || 'Document complet mis à jour dans le Kit Inspecteur'

  const titreDocument = `Preuve USOAP CMA — ${amendement.nomDocument} (${version})`
  const extraitTexte = [
    `Document Kit Inspecteur : ${amendement.nomDocument}`,
    `Critère USOAP CMA : ${ec} — ${libelleEc}`,
    `Rubrique de preuve suggérée : ${rubrique.code} — ${rubrique.libelle}`,
    `Version : ${version}`,
    `Motif de l’amendement : ${amendement.motif}`,
    amendement.numeroAmendement ? `N° d’amendement : ${amendement.numeroAmendement}` : '',
    amendement.referenceAmendement ? `Référence : ${amendement.referenceAmendement}` : '',
    amendement.auteurNom ? `Auteur : ${amendement.auteurNom}` : '',
    `Document complet publié : ${fichier}`,
    'Source : collecte automatique du Kit Inspecteur lors de l’amendement (preuve à rattacher aux PQ et à valider).',
  ].filter(Boolean).join('\n').slice(0, 4000)

  const descriptionDocument = [
    `Preuve documentaire générée automatiquement par le Kit Inspecteur lors de l’amendement de « ${amendement.nomDocument} » (${version}).`,
    `Critère USOAP CMA : ${ec} — ${libelleEc}.`,
    `Rubrique suggérée : ${rubrique.code} — ${rubrique.libelle}.`,
    `Motif : ${amendement.motif}`,
  ].join(' ')

  return {
    elementCritique: ec,
    rubrique,
    titreDocument,
    referenceDocument: `KIT-${ec}-${amendement.documentId}`,
    descriptionDocument,
    extraitTexte,
    localisationTexte: `Kit Inspecteur — ${amendement.nomDocument} (${version})`,
    localisationJsonb: {
      source: 'kit_inspecteur',
      element_critique: ec,
      rubrique_suggeree: rubrique.code,
      document_kit_id: amendement.documentId,
      mise_a_jour_id: amendement.miseAJourId || null,
      version_precedente: amendement.versionPrecedente || null,
      version_nouvelle: amendement.versionNouvelle,
      motif: amendement.motif,
      numero_amendement: amendement.numeroAmendement || null,
      reference_amendement: amendement.referenceAmendement || null,
    },
    datePreuve: dateIsoJour(amendement.datePreuve),
  }
}

/** Corps JSON de POST /api/usoap/preuves (preuve créée en brouillon). */
export function construirePayloadPreuveUsoap(
  meta: MetaCollectePreuveUsoap,
  documentId: string,
  versionId?: string | null,
): Record<string, unknown> {
  return {
    document_id: documentId,
    version_id: versionId || null,
    localisation_texte: meta.localisationTexte,
    localisation_jsonb: meta.localisationJsonb,
    extrait_texte: meta.extraitTexte,
    date_preuve: meta.datePreuve,
    nature: 'documentaire',
    pertinence: 'directe',
    source_creation: 'import',
  }
}
