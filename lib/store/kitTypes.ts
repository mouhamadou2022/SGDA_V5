// lib/store/kitTypes.ts — Phase 2 (monolithe modulaire)
// Types documentaires du Kit Inspecteur (source unique, réexportés par lib/store.ts).

export type TypeDocumentOACI =
  | 'RAS-14'
  | 'RAS-19'
  | 'Circulaires'
  | 'Guides'
  | 'Checklists'
  | 'Procédures'
  | 'Rapports'
  | 'Formulaires'

export type FormatDocument = 'PDF' | 'DOCX' | 'XLS' | 'PPT' | 'ZIP'

export interface KitDocExtrait {
  reference: string
  titre: string
  contenu_resume: string
  statut: 'ACTIF' | 'NOUVEAU' | 'MODIFIE' | 'OBSOLETE' | 'ABROGE' | 'CONFLIT'
  domaines: string[]
  type_entite_cible: 'aerodrome' | 'helistation' | 'mixte' | 'tous'
  seuil_numerique?: string
  source_document_id: string
  detecte_le: string
  /** Fenêtre d'applicabilité de la disposition (moteur temporalité générique). */
  applicable_du?: string
  applicable_au?: string
  libelle_applicabilite?: string
}

export interface KitChecklistItemGenere {
  id: string
  numero: string
  reference_reglementaire: string
  point_verification: string
  directive_preuve: string
  directive_sa?: string
  directive_ns?: string
  directive_nv?: string
  directive_na?: string
  domaine: string
  sous_domaine?: string
  type_entite_cible: 'aerodrome' | 'helistation' | 'mixte' | 'tous'
  source_document_id: string
  // ── Temporalité réglementaire (Lot 2, optionnel) ───────────────────────────
  applicable_du?: string
  applicable_au?: string
  libelle_applicabilite?: string
  statut_temporal?: 'en_vigueur' | 'a_venir' | 'perimee' | 'inconnu'
  date_reference_temporalite?: string
  alerte_temporalite?: 'aucune' | 'echeance_proche' | 'version_alternative' | 'non_applicable'
  message_temporalite?: string
  reference_alternative?: string
  identifiant_temporel?: string
  jours_avant_echeance?: number
}
