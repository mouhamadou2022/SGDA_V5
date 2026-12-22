// lib/usoap/documents/service.ts
// Bibliothèque documentaire USOAP : documents uniques, versions immuables
// stockées dans le bucket privé usoap-evidence, extraction déterministe
// (DOCX/XLSX/TXT/PDF simple) et index full-text (chunks + tsvector SQL).

import crypto from 'crypto'
import { unzipSync } from 'fflate'
import type { SupabaseClient } from '@supabase/supabase-js'
import { journaliserAudit, emettreEvenement } from '@/lib/usoap/audit'
import { ErreurUsoap, type ActeurUsoap, type DocumentUsoap } from '@/lib/usoap/types'

export const BUCKET_USOAP = 'usoap-evidence'
const TAILLE_MAX = 50 * 1024 * 1024

function sha256(buffer: Uint8Array): string {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

function nomFichierSecurise(nom: string): string {
  const base = (nom || 'document').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
  return base || 'document'
}

export async function televerserObjetPrive(
  client: SupabaseClient,
  chemin: string,
  buffer: Uint8Array,
  contentType: string,
): Promise<void> {
  const { error } = await client.storage.from(BUCKET_USOAP).upload(chemin, buffer, {
    contentType,
    upsert: false,
  })
  if (error) throw new ErreurUsoap(`Stockage privé : ${error.message}`, 500, 'ECHEC_STOCKAGE')
}

export async function listerDocuments(client: SupabaseClient, params?: { recherche?: string | null; statut?: string | null; limite?: number }) {
  let requete = client.from('usoap_documents').select('*').is('deleted_at', null).order('created_at', { ascending: false })
  if (params?.statut) requete = requete.eq('statut_cycle_vie', params.statut)
  if (params?.recherche) requete = requete.or(`titre.ilike.%${params.recherche}%,reference.ilike.%${params.recherche}%,emetteur.ilike.%${params.recherche}%`)
  if (params?.limite) requete = requete.limit(params.limite)
  const { data, error } = await requete
  if (error) throw new ErreurUsoap(`Lecture des documents impossible : ${error.message}`, 500)
  return (data ?? []) as DocumentUsoap[]
}

export async function obtenirDocument(client: SupabaseClient, documentId: string) {
  const { data, error } = await client.from('usoap_documents').select('*').eq('id', documentId).maybeSingle()
  if (error) throw new ErreurUsoap(`Lecture du document impossible : ${error.message}`, 500)
  if (!data) throw new ErreurUsoap('Document introuvable.', 404, 'DOCUMENT_INTROUVABLE')
  const { data: versions } = await client
    .from('usoap_document_versions')
    .select('*')
    .eq('document_id', documentId)
    .order('numero_version', { ascending: false })
  const { data: extractions } = await client
    .from('usoap_document_extractions')
    .select('id, version_id, methode, statut, nb_pages, erreur, termine_le, created_at')
    .eq('document_id', documentId)
    .order('created_at', { ascending: false })
    .limit(20)
  return { document: data as DocumentUsoap, versions: versions ?? [], extractions: extractions ?? [] }
}

export interface NouveauDocumentParams {
  titre: string
  typeDocument?: string
  emetteur?: string | null
  reference?: string | null
  versionLibelle?: string | null
  dateDocument?: string | null
  langue?: string
  description?: string | null
  origine?: 'televerse' | 'lien_externe' | 'interne_aerorisq'
  origineTable?: string | null
  origineId?: string | null
  urlSource?: string | null
  acteur: ActeurUsoap
  buffer?: Uint8Array | null
  fichierNom?: string | null
  fichierMime?: string | null
}

export async function creerDocument(client: SupabaseClient, params: NouveauDocumentParams) {
  if (params.buffer && params.buffer.length > TAILLE_MAX) {
    throw new ErreurUsoap('Fichier supérieur à 50 Mo.', 413, 'FICHIER_TROP_GRAND')
  }
  const empreinte = params.buffer ? sha256(params.buffer) : null
  const { data: doc, error } = await client
    .from('usoap_documents')
    .insert({
      titre: params.titre.trim(),
      type_document: params.typeDocument || 'autre',
      emetteur: params.emetteur || null,
      reference: params.reference || null,
      version_libelle: params.versionLibelle || null,
      date_document: params.dateDocument || null,
      langue: params.langue || 'fr',
      statut_cycle_vie: params.buffer || params.origine === 'interne_aerorisq' || params.urlSource ? 'actif' : 'brouillon',
      origine: params.origine || 'televerse',
      origine_table: params.origineTable || null,
      origine_id: params.origineId || null,
      url_source: params.urlSource || null,
      fichier_nom: params.fichierNom || null,
      fichier_mime: params.fichierMime || null,
      fichier_taille: params.buffer ? params.buffer.length : null,
      empreinte_sha256: empreinte,
      description: params.description || null,
      created_by: params.acteur.userId,
    })
    .select('*')
    .single()
  if (error || !doc) throw new ErreurUsoap(`Création du document impossible : ${error?.message}`, 500)

  let version = null
  if (params.buffer && params.buffer.length > 0) {
    version = await ajouterVersionDocument(client, {
      documentId: doc.id,
      buffer: params.buffer,
      fichierNom: params.fichierNom || `${nomFichierSecurise(params.titre)}.bin`,
      fichierMime: params.fichierMime || 'application/octet-stream',
      dateDocument: params.dateDocument || null,
      motif: 'Version initiale',
      acteur: params.acteur,
    })
  }
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'creation_document',
    entiteType: 'document',
    entiteId: doc.id,
    apres: { titre: params.titre, origine: params.origine || 'televerse' },
  })
  return { document: doc as DocumentUsoap, version }
}

export async function ajouterVersionDocument(
  client: SupabaseClient,
  params: {
    documentId: string
    buffer: Uint8Array
    fichierNom: string
    fichierMime: string
    dateDocument?: string | null
    motif?: string | null
    acteur: ActeurUsoap
  },
) {
  if (!params.buffer || params.buffer.length === 0) throw new ErreurUsoap('Fichier vide.', 400, 'FICHIER_VIDE')
  if (params.buffer.length > TAILLE_MAX) throw new ErreurUsoap('Fichier supérieur à 50 Mo.', 413, 'FICHIER_TROP_GRAND')
  const { data: doc } = await client.from('usoap_documents').select('*').eq('id', params.documentId).maybeSingle()
  if (!doc) throw new ErreurUsoap('Document introuvable.', 404, 'DOCUMENT_INTROUVABLE')
  const { data: versions } = await client
    .from('usoap_document_versions')
    .select('numero_version, statut')
    .eq('document_id', params.documentId)
  const numero = Math.max(0, ...(versions ?? []).map(v => Number(v.numero_version) || 0)) + 1
  const empreinte = sha256(params.buffer)
  const chemin = `documents/${params.documentId}/v${numero}-${crypto.randomUUID()}-${nomFichierSecurise(params.fichierNom)}`
  await televerserObjetPrive(client, chemin, params.buffer, params.fichierMime || 'application/octet-stream')

  const { data: version, error } = await client
    .from('usoap_document_versions')
    .insert({
      document_id: params.documentId,
      numero_version: numero,
      fichier_path: chemin,
      fichier_nom: params.fichierNom,
      fichier_mime: params.fichierMime,
      fichier_taille: params.buffer.length,
      sha256: empreinte,
      date_document: params.dateDocument || null,
      motif: params.motif || null,
      depose_par: params.acteur.userId,
      statut: 'active',
    })
    .select('*')
    .single()
  if (error || !version) throw new ErreurUsoap(`Version documentaire impossible : ${error?.message}`, 500)

  if (numero > 1) {
    await client
      .from('usoap_document_versions')
      .update({ statut: 'remplacee' })
      .eq('document_id', params.documentId)
      .lt('numero_version', numero)
      .eq('statut', 'active')
  }
  await client
    .from('usoap_documents')
    .update({
      version_courante_id: version.id,
      fichier_nom: params.fichierNom,
      fichier_mime: params.fichierMime,
      fichier_taille: params.buffer.length,
      empreinte_sha256: empreinte,
      statut_cycle_vie: 'actif',
    })
    .eq('id', params.documentId)
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'nouvelle_version_document',
    entiteType: 'document',
    entiteId: params.documentId,
    apres: { version: numero, sha256: empreinte },
  })
  await emettreEvenement(client, {
    typeEvenement: 'document_version',
    entiteType: 'document',
    entiteId: params.documentId,
    payload: { version: numero, sha256: empreinte },
    acteur: params.acteur,
  })
  return version
}

function decoderEntites(texte: string): string {
  return texte
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
}

function extraireDocx(buffer: Uint8Array): { texte: string; paragraphes: Array<{ texte: string; page: number }> } {
  const archive = unzipSync(buffer)
  const xml = archive['word/document.xml']
  if (!xml) throw new Error('DOCX invalide : word/document.xml absent')
  const doc = new TextDecoder('utf-8').decode(xml)
  const paragraphes: Array<{ texte: string; page: number }> = []
  for (const p of doc.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)) {
    const morceaux = [...p[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map(m => decoderEntites(m[1]))
    const texte = morceaux.join('').trim()
    if (texte) paragraphes.push({ texte, page: 1 })
  }
  return { texte: paragraphes.map(p => p.texte).join('\n\n'), paragraphes }
}

function extraireXlsx(buffer: Uint8Array): { texte: string; paragraphes: Array<{ texte: string; page: number }> } {
  const archive = unzipSync(buffer)
  const partages: string[] = []
  if (archive['xl/sharedStrings.xml']) {
    const xml = new TextDecoder('utf-8').decode(archive['xl/sharedStrings.xml'])
    for (const si of xml.matchAll(/<si>[\s\S]*?<\/si>/g)) {
      const texte = [...si[0].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => decoderEntites(m[1])).join('')
      partages.push(texte)
    }
  }
  const lignes: string[] = []
  const feuilles = Object.keys(archive).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()
  for (const nom of feuilles) {
    const xml = new TextDecoder('utf-8').decode(archive[nom])
    for (const row of xml.matchAll(/<row(?:\s[^>]*)?>[\s\S]*?<\/row>/g)) {
      const cellules = [...row[0].matchAll(/<c(?:\s[^>]*)?>([\s\S]*?)<\/c>/g)].map(c => {
        const attrs = c[0].match(/<c([^>]*)>/)?.[1] || ''
        const valeur = c[0].match(/<v>([\s\S]*?)<\/v>/)?.[1] || ''
        if (/t="s"/.test(attrs)) return partages[Number(valeur)] ?? ''
        if (/t="inlineStr"/.test(attrs)) {
          return [...c[0].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => decoderEntites(m[1])).join('')
        }
        return decoderEntites(valeur)
      }).filter(Boolean)
      if (cellules.length > 0) lignes.push(cellules.join(' | '))
    }
  }
  return { texte: lignes.join('\n'), paragraphes: lignes.map(l => ({ texte: l, page: 1 })) }
}

function extraireTexteBrut(buffer: Uint8Array): { texte: string; paragraphes: Array<{ texte: string; page: number }> } {
  const texte = new TextDecoder('utf-8').decode(buffer)
  const paragraphes = texte.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
  return { texte, paragraphes: paragraphes.map(p => ({ texte: p, page: 1 })) }
}

function extrairePdfSimple(buffer: Uint8Array): { texte: string; paragraphes: Array<{ texte: string; page: number }> } {
  const brut = Buffer.from(buffer).toString('latin1')
  const blocs: string[] = []
  let page = 1
  for (const pageMatch of brut.matchAll(/\/Type\s*\/Page[\s\S]{0,200}?\/Contents\s+(\d+)\s+\d+\s+R/g)) {
    void pageMatch
  }
  for (const m of brut.matchAll(/\((?:\\.|[^\\)])*\)\s*Tj/g)) {
    const texte = m[0].replace(/\)\s*Tj$/, '').replace(/^\(/, '')
      .replace(/\\n/g, '\n').replace(/\\r/g, '').replace(/\\t/g, ' ').replace(/\\([()\\])/g, '$1')
    if (texte.trim()) blocs.push(texte.trim())
  }
  for (const m of brut.matchAll(/\[([\s\S]*?)\]\s*TJ/g)) {
    const morceaux = [...m[1].matchAll(/\((?:\\.|[^\\)])*\)/g)].map(x => x[0].slice(1, -1))
    const texte = morceaux.join('').replace(/\\([()\\])/g, '$1').trim()
    if (texte) blocs.push(texte)
  }
  if (blocs.length === 0) throw new Error('PDF sans texte extractible (scan probable) : utilisez une saisie manuelle ou une version texte.')
  const paragraphes = blocs.map(t => ({ texte: t, page }))
  page += 1
  return { texte: blocs.join('\n'), paragraphes }
}

function decouperEnChunks(paragraphes: Array<{ texte: string; page: number }>, tailleMax = 1400) {
  const chunks: Array<{ texte: string; page: number }> = []
  let courant = ''
  let pageCourante = 1
  for (const p of paragraphes) {
    if (!courant) pageCourante = p.page
    if (courant && (courant.length + p.texte.length + 2) > tailleMax) {
      chunks.push({ texte: courant, page: pageCourante })
      courant = ''
      pageCourante = p.page
    }
    if (p.texte.length > tailleMax) {
      for (let i = 0; i < p.texte.length; i += tailleMax) {
        chunks.push({ texte: p.texte.slice(i, i + tailleMax), page: p.page })
      }
      courant = ''
    } else {
      courant = courant ? `${courant}\n\n${p.texte}` : p.texte
    }
  }
  if (courant) chunks.push({ texte: courant, page: pageCourante })
  return chunks
}

export async function extraireDocument(
  client: SupabaseClient,
  params: { documentId: string; versionId?: string | null; acteur: ActeurUsoap },
) {
  const { data: doc } = await client.from('usoap_documents').select('*').eq('id', params.documentId).maybeSingle()
  if (!doc) throw new ErreurUsoap('Document introuvable.', 404, 'DOCUMENT_INTROUVABLE')
  let versionId = params.versionId || doc.version_courante_id
  if (!versionId) {
    const { data: derniere } = await client
      .from('usoap_document_versions')
      .select('id')
      .eq('document_id', params.documentId)
      .order('numero_version', { ascending: false })
      .limit(1)
      .maybeSingle()
    versionId = derniere?.id || null
  }
  if (!versionId) throw new ErreurUsoap('Aucune version de fichier à extraire.', 409, 'AUCUNE_VERSION')

  const { data: version } = await client.from('usoap_document_versions').select('*').eq('id', versionId).maybeSingle()
  if (!version || !version.fichier_path) {
    throw new ErreurUsoap('Version ou fichier introuvable.', 404, 'VERSION_INTROUVABLE')
  }
  const { data: blob, error: errTel } = await client.storage.from(BUCKET_USOAP).download(version.fichier_path)
  if (errTel || !blob) throw new ErreurUsoap(`Téléchargement du fichier impossible : ${errTel?.message}`, 500)
  const buffer = new Uint8Array(await blob.arrayBuffer())
  const nom = String(version.fichier_nom || doc.fichier_nom || '').toLowerCase()
  const mime = String(version.fichier_mime || doc.fichier_mime || '').toLowerCase()

  let methode = 'saisie_manuel'
  let resultat: { texte: string; paragraphes: Array<{ texte: string; page: number }> }
  const estImage = /^image\//.test(mime) || /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(nom)
  const estTexte = /^text\//.test(mime) || /\.(txt|csv|md|json)$/i.test(nom)
  try {
    if (nom.endsWith('.docx') || mime.includes('wordprocessingml')) {
      methode = 'docx_natif'
      resultat = extraireDocx(buffer)
    } else if (nom.endsWith('.xlsx') || mime.includes('spreadsheetml')) {
      methode = 'xlsx_natif'
      resultat = extraireXlsx(buffer)
    } else if (nom.endsWith('.pdf') || mime.includes('pdf')) {
      methode = 'pdf_texte'
      resultat = extrairePdfSimple(buffer)
    } else if (estTexte) {
      methode = 'saisie_manuel'
      resultat = extraireTexteBrut(buffer)
    } else if (estImage) {
      methode = 'ocr_vision'
      throw new Error('Image importée : analyse basée sur les métadonnées et le commentaire (aucun OCR local disponible). Le document original est conservé comme preuve.')
    } else {
      methode = 'saisie_manuel'
      throw new Error('Format binaire non pris en charge pour l’extraction automatique (utilisez PDF texte, DOCX, XLSX, TXT ou image). Le document original est conservé.')
    }
  } catch (error) {
    const message = (error as Error).message
    const { data: echec } = await client
      .from('usoap_document_extractions')
      .insert({
        document_id: params.documentId,
        version_id: versionId,
        methode,
        statut: 'echec',
        erreur: message,
      })
      .select('*')
      .single()
    await journaliserAudit(client, {
      acteur: params.acteur,
      action: 'extraction_document_echec',
      entiteType: 'document',
      entiteId: params.documentId,
      apres: { erreur: message },
    })
    return { statut: 'echec', erreur: message, extraction: echec }
  }

  const empreinteTexte = sha256(new TextEncoder().encode(resultat.texte))
  const chunks = decouperEnChunks(resultat.paragraphes)

  const { data: extraction, error: errExt } = await client
    .from('usoap_document_extractions')
    .insert({
      document_id: params.documentId,
      version_id: versionId,
      methode,
      statut: 'terminee',
      texte_integral: resultat.texte,
      structure: { nb_paragraphes: resultat.paragraphes.length, nb_chunks: chunks.length },
      nb_pages: Math.max(1, ...resultat.paragraphes.map(p => p.page)),
      empreinte_texte: empreinteTexte,
      termine_le: new Date().toISOString(),
    })
    .select('*')
    .single()
  if (errExt || !extraction) throw new ErreurUsoap(`Enregistrement de l'extraction impossible : ${errExt?.message}`, 500)

  await client
    .from('usoap_document_chunks')
    .delete()
    .eq('document_id', params.documentId)
    .eq('version_id', versionId)

  let offset = 0
  const lignes = chunks.map((c, index) => {
    const debut = offset
    offset += c.texte.length + 2
    return {
      document_id: params.documentId,
      version_id: versionId,
      extraction_id: extraction.id,
      chunk_id: `${versionId}:${index + 1}`,
      page: c.page,
      section: `Bloc ${index + 1}`,
      paragraphe: c.texte.slice(0, 120),
      offset_debut: debut,
      offset_fin: debut + c.texte.length,
      texte: c.texte,
      empreinte: sha256(new TextEncoder().encode(c.texte)),
      ordre: index,
    }
  })
  for (let i = 0; i < lignes.length; i += 100) {
    const { error: errChunks } = await client.from('usoap_document_chunks').insert(lignes.slice(i, i + 100))
    if (errChunks) throw new ErreurUsoap(`Indexation des chunks impossible : ${errChunks.message}`, 500)
  }
  await journaliserAudit(client, {
    acteur: params.acteur,
    action: 'extraction_document',
    entiteType: 'document',
    entiteId: params.documentId,
    apres: { version_id: versionId, methode, nb_chunks: lignes.length },
  })
  await emettreEvenement(client, {
    typeEvenement: 'document_extrait',
    entiteType: 'document',
    entiteId: params.documentId,
    payload: { version_id: versionId, nb_chunks: lignes.length },
    acteur: params.acteur,
  })
  return {
    statut: 'terminee',
    extraction,
    nb_chunks: lignes.length,
    methode,
    apercu: resultat.texte.slice(0, 500),
  }
}

export async function rechercherChunks(
  client: SupabaseClient,
  params: { requete: string; documentId?: string | null; limite?: number },
) {
  const requete = params.requete.trim()
  if (!requete) return []
  const limite = Math.max(1, Math.min(50, params.limite || 20))
  let q = client
    .from('usoap_document_chunks')
    .select('id, document_id, version_id, chunk_id, page, section, paragraphe, texte, ordre, document:usoap_documents(titre, type_document, reference)')
    .limit(limite)
  if (params.documentId) q = q.eq('document_id', params.documentId)
  const { data, error } = await q.textSearch('tsv', requete, { type: 'websearch', config: 'french' })
  if (!error && data && data.length > 0) return data
  // Repli lexical déterministe si la requête full-text ne retourne rien.
  let q2 = client
    .from('usoap_document_chunks')
    .select('id, document_id, version_id, chunk_id, page, section, paragraphe, texte, ordre, document:usoap_documents(titre, type_document, reference)')
    .ilike('texte', `%${requete.replace(/[%_]/g, '')}%`)
    .limit(limite)
  if (params.documentId) q2 = q2.eq('document_id', params.documentId)
  const { data: data2, error: err2 } = await q2
  if (err2) throw new ErreurUsoap(`Recherche documentaire impossible : ${err2.message}`, 500)
  return data2 ?? []
}

export async function urlSigneeDocument(
  client: SupabaseClient,
  params: { documentId: string; versionId?: string | null; acteur?: ActeurUsoap | null },
) {
  const { data: doc } = await client.from('usoap_documents').select('*').eq('id', params.documentId).maybeSingle()
  if (!doc) throw new ErreurUsoap('Document introuvable.', 404, 'DOCUMENT_INTROUVABLE')
  const versionId = params.versionId || doc.version_courante_id
  if (!versionId) throw new ErreurUsoap('Aucun fichier stocké pour ce document.', 409, 'AUCUN_FICHIER')
  const { data: version } = await client.from('usoap_document_versions').select('*').eq('id', versionId).maybeSingle()
  if (!version?.fichier_path) throw new ErreurUsoap('Version stockée introuvable.', 404, 'VERSION_INTROUVABLE')
  const { data: signed, error } = await client.storage.from(BUCKET_USOAP).createSignedUrl(version.fichier_path, 300)
  if (error || !signed) throw new ErreurUsoap(`Lien de téléchargement impossible : ${error?.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur || null,
    action: 'telechargement_document',
    entiteType: 'document',
    entiteId: params.documentId,
    apres: { version_id: versionId, expire_secondes: 300 },
  })
  return { url: signed.signedUrl, expire_secondes: 300, fichier_nom: version.fichier_nom }
}

export async function marquerDocumentObsolete(
  client: SupabaseClient,
  documentId: string,
  acteur: ActeurUsoap,
  motif?: string | null,
) {
  const { data, error } = await client
    .from('usoap_documents')
    .update({ statut_cycle_vie: 'obsolete' })
    .eq('id', documentId)
    .select('*')
    .single()
  if (error) throw new ErreurUsoap(`Mise à jour du document impossible : ${error.message}`, 500)
  await client.from('usoap_preuves').update({ etat_validation: 'obsolete', obsolete_le: new Date().toISOString() }).eq('document_id', documentId).eq('etat_validation', 'validee')
  await journaliserAudit(client, {
    acteur,
    action: 'document_obsolete',
    entiteType: 'document',
    entiteId: documentId,
    apres: { statut_cycle_vie: 'obsolete', motif: motif || null },
  })
  await emettreEvenement(client, {
    typeEvenement: 'document_obsolete',
    entiteType: 'document',
    entiteId: documentId,
    payload: { motif: motif || null },
    acteur,
  })
  return data as DocumentUsoap
}
