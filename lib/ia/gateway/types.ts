// lib/ia/gateway/types.ts
// Types partagés (client + serveur) du AI Gateway souverain AERORISQ.
// Aucun import serveur ici : ce fichier est sûr à importer côté client.

export type NiveauConfidentialite = 'public' | 'interne' | 'confidentiel'

export type TacheIA =
  | 'assistant_public'
  | 'supervision_publique'
  | 'quiz_public'
  | 'chat_interne'
  | 'copilote_document'
  | 'redaction_ecart'
  | 'analyse_risque'
  | 'analyse_evenement'
  | 'synthese_risque'
  | 'recommandations'
  | 'bowtie'
  | 'plan_actions'
  | 'rapport_surveillance'
  | 'certification'
  | 'checklist'
  | 'registre'
  | 'generation_contenu'
  | 'analyse_generique'
  | 'transcription_audio'

export type StatutAppelIA = 'succes' | 'echec'
export type ModeExecutionIA = 'local' | 'cloud'

export interface DefinitionTacheIA {
  id: TacheIA
  libelle: string
  confidentialite: NiveauConfidentialite
  /** Par défaut : le local (Ollama/AERORISQ local) passe avant le cloud. */
  localFirstDefaut: boolean
  /**
   * Autorisation cloud par défaut (les providers cloud doivent en plus être
   * explicitement activés par IA_ENABLE_<PROVIDER>=true).
   */
  cloudAutoriseDefaut: boolean
}

export interface PolitiqueTacheIA {
  tache: TacheIA
  libelle: string
  confidentialite: NiveauConfidentialite
  localFirst: boolean
  cloudAutorise: boolean
  providersAutorises?: string[]
  desactivee: boolean
  motifDesactivation?: string
  /** Explication lisible de la décision cloud/local (journal + erreurs). */
  motifCloud: string
}

export class GatewayIABloqueeError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'GatewayIABloqueeError'
    this.code = code
  }
}
