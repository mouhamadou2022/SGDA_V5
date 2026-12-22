// lib/usoap/types.ts
// Types partagés du module USOAP CMA AGA (façade des lignes usoap_*).

export type Json = Record<string, unknown> | unknown[] | string | number | boolean | null

export interface EditionUsoap {
  id: string
  domaine_code: string
  code_edition: string
  libelle: string
  revision: string | null
  langue: string
  date_edition: string | null
  date_reception: string | null
  source_document_id: string | null
  empreinte_source: string | null
  nb_pq_attendu: number | null
  nb_pq_importees: number | null
  statut: 'brouillon' | 'active' | 'remplacee' | 'archivee'
  metadata: Json
  importe_par: string | null
  valide_par: string | null
  valide_le: string | null
  created_at: string
  updated_at: string
}

export interface PqVersionUsoap {
  id: string
  pq_id: string
  edition_id: string
  numero_affiche: string
  question_texte: string
  directives_texte: string
  references_oaci: string | null
  ppq: boolean
  ec_code: string
  notes_auditeur: string | null
  ordre: number
  empreinte_contenu: string
  statut_ligne: string
  metadata: Json
  created_at: string
  pq?: { code_canonique?: string } | Array<{ code_canonique?: string }> | null
}

export interface CycleUsoap {
  id: string
  domaine_code: string
  code: string
  libelle: string
  statut: 'en_cours' | 'cloture' | 'archive'
  date_ouverture: string
  date_cloture: string | null
  edition_id: string
  created_by: string | null
  valide_par: string | null
  valide_le: string | null
  created_at: string
  updated_at: string
}

export interface MissionUsoap {
  id: string
  cycle_id: string
  type_mission: 'full_scope' | 'icvm'
  code_oaci: string | null
  titre: string
  ordre_sequence: number
  date_debut: string | null
  date_fin: string | null
  date_confirmation_oaci: string | null
  statut: 'confirmee_oaci' | 'realisee' | 'annulee'
  edition_id: string
  perimetre_type: 'complet' | 'partiel' | 'cible'
  perimetre: Json
  document_rapport_id: string | null
  reference_oaci: string | null
  observations: string | null
  cree_par: string | null
  valide_par: string | null
  valide_le: string | null
  created_at: string
  updated_at: string
}

export interface ResultatOfficielUsoap {
  id: string
  cycle_id: string
  mission_id: string
  pq_id: string
  pq_version_id: string
  statut_officiel: 'satisfaisant' | 'non_satisfaisant' | 'non_applicable' | 'non_evalue'
  date_resultat: string | null
  reference_oaci: string | null
  source_document_id: string | null
  observation: string | null
  actif: boolean
  remplace_id: string | null
  statut_enregistrement: 'saisi' | 'valide' | 'corrige'
  saisi_par: string | null
  saisi_le: string
  valide_par: string | null
  valide_le: string | null
  created_at: string
}

export interface DeficienceUsoap {
  id: string
  cycle_id: string
  mission_origine_id: string | null
  pq_id: string
  pq_version_id: string
  ec_code: string
  code_officiel: string | null
  libelle: string
  description: string | null
  reference_oaci: string | null
  source_document_id: string | null
  date_identification: string | null
  statut_interne: 'ouverte' | 'en_traitement' | 'mise_en_oeuvre_demontree' | 'efficacite_verifiee' | 'resolue_interne'
  statut_officiel: 'ouverte' | 'resolue_oaci'
  date_resolution_interne: string | null
  date_resolution_officielle: string | null
  pac_principal_id: string | null
  saisi_par: string | null
  valide_par: string | null
  valide_le: string | null
  created_at: string
  updated_at: string
}

export interface DocumentUsoap {
  id: string
  titre: string
  type_document: string
  emetteur: string | null
  reference: string | null
  version_libelle: string | null
  date_document: string | null
  langue: string
  statut_cycle_vie: string
  origine: string
  origine_table: string | null
  origine_id: string | null
  url_source: string | null
  fichier_nom: string | null
  fichier_mime: string | null
  fichier_taille: number | null
  version_courante_id: string | null
  empreinte_sha256: string | null
  description: string | null
  metadata: Json
  created_by: string | null
  deleted_at: string | null
  created_at: string
  updated_at: string
}

export interface PreuveUsoap {
  id: string
  document_id: string | null
  version_id: string | null
  extraction_id: string | null
  chunk_pk: string | null
  localisation_texte: string | null
  localisation_jsonb: Json
  extrait_texte: string | null
  date_preuve: string | null
  nature: string
  pertinence: string
  etat_validation: string
  source_creation: string
  valide_par: string | null
  valide_le: string | null
  motif_validation: string | null
  obsolete_le: string | null
  metadata: Json
  created_by: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export interface EvaluationUsoap {
  id: string
  cycle_id: string
  pq_id: string
  edition_id: string
  statut_interne: string
  justification: string | null
  synthese: string | null
  statut_interne_valide: string | null
  source_decision: string
  etat_cycle_vie: string
  a_reviser: boolean
  motif_a_reviser: string | null
  propose_par: string | null
  propose_le: string | null
  valide_par: string | null
  valide_le: string | null
  version: number
  created_at: string
  updated_at: string
}

export interface PacUsoap {
  id: string
  cycle_id: string
  reference: string
  titre: string
  description: string | null
  origine: string
  statut_soumission_oaci: string
  date_soumission: string | null
  date_evaluation_oaci: string | null
  date_acceptation: string | null
  reference_oaci: string | null
  document_soumission_id: string | null
  statut_mise_en_oeuvre: string
  etape_courante: string
  ec_principal: string
  echeance_cible: string | null
  responsable_structure_id: string | null
  responsable_id: string | null
  created_by: string | null
  valide_par: string | null
  valide_le: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export interface EtapePacUsoap {
  id: string
  pac_id: string
  etape: string
  ordre: number
  statut: string
  date_prevue: string | null
  date_atteinte: string | null
  declaree_par: string | null
  realisee_par: string | null
  validee_par: string | null
  validee_le: string | null
  niveau_validation: string
  reference_oaci: string | null
  commentaire: string | null
  created_at: string
  updated_at: string
}

export interface ActeurUsoap {
  userId: string
  role: string
  email?: string
}

export interface ReponseListe<T> {
  items: T[]
  total?: number
}

export class ErreurUsoap extends Error {
  statut: number
  code: string
  details?: unknown
  constructor(message: string, statut = 400, code = 'ERREUR_USOAP', details?: unknown) {
    super(message)
    this.name = 'ErreurUsoap'
    this.statut = statut
    this.code = code
    this.details = details
  }
}
