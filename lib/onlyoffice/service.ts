// lib/onlyoffice/service.ts
// Accès serveur (service_role) aux documents Word ONLYOFFICE : bucket Storage
// privé `rapport-documents` + table `rapport_documents_word`.

import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { canEditSurveillanceContent } from '@/lib/config'
import { BUCKET_RAPPORTS_WORD } from './config'
import type { DocumentWordRapport } from './types'

export interface SurveillanceRapportLegere {
  id: string
  statut?: string | null
  chef_id?: string | null
}

export function sha256Buffer(buffer: Buffer | Uint8Array): string {
  return createHash('sha256').update(buffer).digest('hex')
}

export function estDocxValide(buffer: Buffer | Uint8Array): boolean {
  return buffer.length > 4 && buffer[0] === 0x50 && buffer[1] === 0x4b
}

export function normaliserNomFichierWord(nom: string | null | undefined, defaut = 'Rapport_surveillance.docx'): string {
  const base = String(nom || '').replace(/\\/g, '/').split('/').pop() || ''
  const sain = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .trim()
  const source = sain || defaut.replace(/\.docx$/i, '') || 'Rapport_surveillance'
  const sansExtension = source.replace(/\.docx$/i, '').trim() || 'Rapport_surveillance'
  return `${sansExtension.slice(0, 115)}.docx`
}

export async function chargerSurveillanceRapport(
  admin: SupabaseClient,
  surveillanceId: string,
): Promise<SurveillanceRapportLegere | null> {
  const { data, error } = await admin
    .from('surveillances')
    .select('id, statut, chef_id')
    .eq('id', surveillanceId)
    .maybeSingle()
  if (error) throw new Error(`Lecture surveillance impossible : ${error.message}`)
  return (data as SurveillanceRapportLegere | null) || null
}

export async function utilisateurAutoriseEditionRapport(
  admin: SupabaseClient,
  surveillance: SurveillanceRapportLegere,
  userId: string | null,
): Promise<boolean> {
  if (!userId) return false
  const { data: equipe, error } = await admin
    .from('surveillance_equipe')
    .select('utilisateur_id')
    .eq('surveillance_id', surveillance.id)
  if (error) throw new Error(`Lecture équipe impossible : ${error.message}`)
  const equipeIds = ((equipe || []) as Array<{ utilisateur_id?: string }>)
    .map(e => e.utilisateur_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
  return canEditSurveillanceContent(surveillance.chef_id || null, equipeIds, userId)
}

export async function assurerBucketRapportsWord(admin: SupabaseClient): Promise<string | null> {
  const { error } = await admin.storage.getBucket(BUCKET_RAPPORTS_WORD)
  if (!error) return null
  const { error: erreurCreation } = await admin.storage.createBucket(BUCKET_RAPPORTS_WORD, { public: false })
  if (erreurCreation && !/already exists|déjà/i.test(erreurCreation.message)) {
    return erreurCreation.message
  }
  return null
}

export async function listerDocumentsWord(
  admin: SupabaseClient,
  surveillanceId: string,
): Promise<DocumentWordRapport[]> {
  const { data, error } = await admin
    .from('rapport_documents_word')
    .select('*')
    .eq('surveillance_id', surveillanceId)
    .order('version', { ascending: false })
  if (error) throw new Error(`Table rapport_documents_word indisponible : ${error.message}`)
  return (data || []) as DocumentWordRapport[]
}

export async function trouverDernierDocumentWord(
  admin: SupabaseClient,
  surveillanceId: string,
): Promise<DocumentWordRapport | null> {
  const { data, error } = await admin
    .from('rapport_documents_word')
    .select('*')
    .eq('surveillance_id', surveillanceId)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(`Table rapport_documents_word indisponible : ${error.message}`)
  return (data as DocumentWordRapport | null) || null
}

export async function prochaineVersionWord(admin: SupabaseClient, surveillanceId: string): Promise<number> {
  const dernier = await trouverDernierDocumentWord(admin, surveillanceId)
  return (dernier?.version || 0) + 1
}

export interface NouveauDocumentWord {
  surveillanceId: string
  version: number
  storagePath: string
  nomFichier: string
  tailleOctets: number
  sha256: string
  auteurId: string | null
  auteurNom: string | null
  source: 'aerorisq' | 'onlyoffice'
  statut: 'brouillon' | 'enregistre'
  cleOnlyOffice?: string | null
}

export async function creerDocumentWord(
  admin: SupabaseClient,
  doc: NouveauDocumentWord,
): Promise<DocumentWordRapport> {
  const { data, error } = await admin
    .from('rapport_documents_word')
    .insert({
      surveillance_id: doc.surveillanceId,
      version: doc.version,
      storage_path: doc.storagePath,
      nom_fichier: doc.nomFichier,
      taille_octets: doc.tailleOctets,
      sha256: doc.sha256,
      auteur_id: doc.auteurId,
      auteur_nom: doc.auteurNom,
      source: doc.source,
      statut: doc.statut,
      cle_onlyoffice: doc.cleOnlyOffice || null,
    })
    .select('*')
    .single()
  if (error) throw new Error(`Enregistrement version Word impossible : ${error.message}`)
  return data as DocumentWordRapport
}
