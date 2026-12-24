// lib/onlyoffice/types.ts
// Types partagés entre les routes serveur ONLYOFFICE et l'interface SGDA.

export interface DocumentWordRapport {
  id: string
  surveillance_id?: string
  version: number
  storage_path?: string
  nom_fichier: string
  taille_octets: number
  sha256?: string | null
  auteur_id?: string | null
  auteur_nom?: string | null
  source: 'aerorisq' | 'onlyoffice' | string
  statut: 'brouillon' | 'enregistre' | string
  cle_onlyoffice?: string | null
  created_at: string
}

/** Version publique renvoyée au navigateur (sans chemin de stockage interne). */
export type DocumentWordRapportPublic = Omit<DocumentWordRapport, 'storage_path' | 'cle_onlyoffice'>

export interface ReponseConfigurationOnlyOffice {
  documentServerUrl: string
  config: Record<string, unknown> & { token: string }
  version: number
}

export interface ReponseVersionsOnlyOffice {
  configure: boolean
  documentServerUrl: string | null
  versions: DocumentWordRapportPublic[]
}
