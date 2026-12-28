// lib/ia/regulatoryGapAnalyzer.ts
// Regulatory Gap Analyzer (Lot 5) — analyse de couverture réglementaire.
//
// Réutilise strictement l'existant (aucun nouveau modèle ni référentiel) :
//  - DOMAINES_INDIVIDUELS et DOMAINES_SURVEILLANCE (lib/domaines) ;
//  - mappings documentaires par domaine (lib/kitDocMapping) ;
//  - besoinRegenererExtraits / extraits du Kit (lib/ia/rag/reglementaireRag) ;
//  - complianceEngine (écarts / points bloquants) ;
//  - OACI_URGENCY_MAP / getOACIRiskLevel (lib/risque/oaciReference).
//
// Résultat : couverture documentaire par domaine (documents actifs, chapitres,
// fraîcheur), couverture de surveillance, écarts sans référence réglementaire,
// documents à revoir et recommandations priorisées. Aucune écriture, aucun LLM.

import { DOMAINES_INDIVIDUELS } from '@/lib/domaines'
import { getMappingForDomaine, typeOaciCompatible, type SourceMapping } from '@/lib/kitDocMapping'
import { besoinRegenererExtraits } from '@/lib/ia/rag/reglementaireRag'
import { complianceEngine } from '@/lib/ia/engines/complianceEngine'
import { OACI_URGENCY_MAP, getOACIRiskLevel } from '@/lib/risque/oaciReference'
import type { Ecart, KitDocument, Surveillance } from '@/lib/store'

export type PrioriteGap = 'critique' | 'haute' | 'moyenne' | 'basse'
export type TypeEntiteGap = 'aerodrome' | 'helistation' | 'mixte'

export interface DocumentDomaineGap {
  id: string
  nom: string
  reference_base: string
  version: string
  etat: KitDocument['etat']
  aExtraits: boolean
  aContenu: boolean
}

export interface DomaineGap {
  code: string
  label: string
  documents: DocumentDomaineGap[]
  documentsActifs: number
  chapitresAttendus: string[]
  chapitresCouverts: string[]
  chapitresManquants: string[]
  /** 0-1 : part de couverture documentaire du domaine. */
  tauxDocumentaire: number
  derniereSurveillance: string | null
  moisDepuisDerniere: number | null
  surveillanceRecente: boolean
  ecartsOuverts: number
  ecartsCritiques: number
}

export interface EcartSansReference {
  ecartId: string
  reference: string
  domaine: string
  libelle: string
  niveau: string
  urgenceOaci: string | null
}

export interface RecommandationGap {
  priorite: PrioriteGap
  titre: string
  detail: string
  domaine?: string
  action: string
}

export interface DocumentSignale {
  id: string
  nom: string
  reference_base: string
  version: string
  etat: KitDocument['etat']
}

export interface RapportGapReglementaire {
  dateAnalyse: string
  aerodromeId: string | null
  typeEntite: TypeEntiteGap
  domaines: DomaineGap[]
  scoreCouvertureDocumentaire: number
  scoreCouvertureSurveillance: number
  scoreGlobal: number
  documentsObsoletes: DocumentSignale[]
  documentsEnRevision: DocumentSignale[]
  documentsSansTexte: DocumentSignale[]
  documentsExtraitsPauvres: DocumentSignale[]
  ecartsSansReference: EcartSansReference[]
  pointsBloquantsConformite: string[]
  recommandations: RecommandationGap[]
  synthese: string
}

export interface InputGapReglementaire {
  documents: KitDocument[]
  ecarts?: Ecart[]
  surveillances?: Surveillance[]
  aerodromeId?: string | null
  typeEntite?: TypeEntiteGap
  dateReference?: string
}

const MOIS_MS = 30 * 86400000
const SEUIL_SURVEILLANCE_RECENTE_MOIS = 12
const STATUTS_ECART_OUVERTS_EXCLUS = new Set(['cloture'])

function normaliserChapitres(valeur: string | string[] | undefined): string[] {
  if (!valeur) return []
  return (Array.isArray(valeur) ? valeur : [valeur])
    .map(c => String(c).trim())
    .filter(Boolean)
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function texteDocument(doc: Pick<KitDocument, 'reference_base' | 'nom' | 'fichier_nom' | 'type_document_oaci'>): string {
  return [
    doc.reference_base || '',
    doc.nom || '',
    doc.fichier_nom || '',
    doc.type_document_oaci || '',
  ].join(' ')
}

function documentCorrespondAuxSources(
  doc: Pick<KitDocument, 'reference_base' | 'nom' | 'fichier_nom' | 'type_document_oaci'>,
  sources: SourceMapping[],
): boolean {
  const texte = texteDocument(doc)
  return sources.some(s => {
    if (!typeOaciCompatible(s.type_oaci, doc.type_document_oaci)) return false
    return s.ref_pattern.test(texte)
  })
}

function chapitreCouvert(chapitre: string, docs: KitDocument[]): boolean {
  const esc = escapeRegex(String(chapitre || '').trim())
  if (!esc) return false
  // Détection ANCRÉE : un renvoi explicite (§ 3, §3.1.2, chapitre 3, section 3)
  // ou un titre numéroté en début de ligne — jamais un chiffre isolé dans le
  // texte (un « 3 » de 2023 ne couvre pas le chapitre 3).
  const reReference = new RegExp(
    `(?:§\\s*|\\b(?:chapitre|section|partie|titre)\\s+)${esc}(?:\\.\\d+)*\\b`,
    'i',
  )
  const reTitre = new RegExp(
    `(?:^|\\n)\\s*${esc}(?:\\.\\d+)*(?:[.\\-–:]\\s+\\S|\\s+[A-ZÀ-Ý])`,
    'i',
  )
  return docs.some(doc => {
    const extraits = doc.extraits || []
    if (extraits.some(e => {
      const refTitre = `${e.reference || ''} ${e.titre || ''}`
      return reReference.test(refTitre) || reTitre.test(e.titre || '')
    })) return true
    const contenu = doc.contenu_complet || ''
    if (contenu.length > 0 && (reReference.test(contenu) || reTitre.test(contenu))) return true
    return false
  })
}

function derniereSurveillanceDomaine(
  code: string,
  surveillances: Surveillance[],
  maintenant: number,
): { date: string | null; moisDepuis: number | null; recente: boolean } {
  let plusRecente: number | null = null
  for (const s of surveillances) {
    const statut = String(s.statut || '')
    if (statut === 'planifiee') continue
    const portee = Array.isArray(s.portee) ? s.portee : []
    const couvre = portee.includes(code) || portee.includes('AGA') || s.type === 'audit_complet'
    if (!couvre) continue
    const dateStr = s.date_fin || s.date_debut || s.created_at || s.updated_at
    const t = new Date(dateStr).getTime()
    if (!Number.isFinite(t) || t > maintenant) continue
    if (plusRecente === null || t > plusRecente) plusRecente = t
  }
  if (plusRecente === null) return { date: null, moisDepuis: null, recente: false }
  const moisDepuis = Math.max(0, Math.floor((maintenant - plusRecente) / MOIS_MS))
  return {
    date: new Date(plusRecente).toISOString(),
    moisDepuis,
    recente: moisDepuis <= SEUIL_SURVEILLANCE_RECENTE_MOIS,
  }
}

const RANG_PRIORITE: Record<PrioriteGap, number> = { critique: 0, haute: 1, moyenne: 2, basse: 3 }

export function analyserGapsReglementaires(input: InputGapReglementaire): RapportGapReglementaire {
  const dateReference = input.dateReference ? new Date(input.dateReference) : new Date()
  const maintenant = Number.isFinite(dateReference.getTime()) ? dateReference.getTime() : Date.now()
  const aerodromeId = input.aerodromeId?.trim() || null
  const typeEntite: TypeEntiteGap = input.typeEntite === 'helistation' || input.typeEntite === 'mixte'
    ? input.typeEntite
    : 'aerodrome'
  const typeMapping = typeEntite === 'helistation' ? 'helistation' : 'aerodrome'

  const documents = input.documents || []
  const documentsActifs = documents.filter(d => d.etat !== 'obsolete')

  const ecartsFiltres = (input.ecarts || []).filter(e =>
    !aerodromeId || e.aerodrome_id === aerodromeId,
  )
  const surveillancesFiltrees = (input.surveillances || []).filter(s =>
    !aerodromeId || s.aerodrome_id === aerodromeId,
  )

  const domaines: DomaineGap[] = []
  const recommandations: RecommandationGap[] = []

  for (const domaine of DOMAINES_INDIVIDUELS) {
    const code = domaine.code
    const mapping = getMappingForDomaine(code, typeMapping)
    const sources = mapping?.sources || []
    const docsDomaine = documents.filter(d => documentCorrespondAuxSources(d, sources))
    const docsActifsDomaine = docsDomaine.filter(d => d.etat !== 'obsolete')

    const chapitresAttendus = [...new Set(
      sources.flatMap(s => normaliserChapitres(s.chapitre)),
    )]
    const chapitresCouverts = chapitresAttendus.filter(ch => chapitreCouvert(ch, docsActifsDomaine.length > 0 ? docsActifsDomaine : docsDomaine))
    const chapitresManquants = chapitresAttendus.filter(ch => !chapitresCouverts.includes(ch))

    let tauxDocumentaire = 0
    if (docsActifsDomaine.length > 0) {
      const tauxChapitres = chapitresAttendus.length > 0
        ? chapitresCouverts.length / chapitresAttendus.length
        : 1
      const fraicheur = docsActifsDomaine.reduce((s, d) => s + (d.etat === 'a_jour' ? 1 : 0.5), 0) / docsActifsDomaine.length
      tauxDocumentaire = 0.5 + 0.3 * tauxChapitres + 0.2 * fraicheur
    } else if (docsDomaine.length > 0) {
      tauxDocumentaire = 0.15
    }
    tauxDocumentaire = Math.round(Math.max(0, Math.min(1, tauxDocumentaire)) * 100) / 100

    const surv = derniereSurveillanceDomaine(code, surveillancesFiltrees, maintenant)
    const ecartsDomaine = ecartsFiltres.filter(e =>
      !STATUTS_ECART_OUVERTS_EXCLUS.has(e.statut) && e.domaine === code,
    )
    const ecartsCritiques = ecartsDomaine.filter(e => e.niveau_risque === 'critique').length

    domaines.push({
      code,
      label: domaine.label,
      documents: docsDomaine.map(d => ({
        id: d.id,
        nom: d.nom,
        reference_base: d.reference_base || '',
        version: d.version,
        etat: d.etat,
        aExtraits: (d.extraits || []).length > 0,
        aContenu: (d.contenu_complet || '').trim().length >= 50,
      })),
      documentsActifs: docsActifsDomaine.length,
      chapitresAttendus,
      chapitresCouverts,
      chapitresManquants,
      tauxDocumentaire,
      derniereSurveillance: surv.date,
      moisDepuisDerniere: surv.moisDepuis,
      surveillanceRecente: surv.recente,
      ecartsOuverts: ecartsDomaine.length,
      ecartsCritiques,
    })

    if (docsActifsDomaine.length === 0) {
      recommandations.push({
        priorite: ecartsCritiques > 0 ? 'critique' : 'haute',
        titre: `Document réglementaire manquant — ${code}`,
        detail: docsDomaine.length > 0
          ? `Seul(s) document(s) obsolète(s) disponible(s) pour le domaine ${domaine.label}.`
          : `Aucun document actif du Kit ne couvre le domaine ${domaine.label}.`,
        domaine: code,
        action: `Ajouter ou réactiver un document de référence pour le domaine ${code}.`,
      })
    } else {
      if (docsActifsDomaine.every(d => d.etat !== 'a_jour')) {
        recommandations.push({
          priorite: 'moyenne',
          titre: `Document(s) en révision — ${code}`,
          detail: `Le domaine ${code} ne s'appuie que sur des documents en révision.`,
          domaine: code,
          action: 'Finaliser la révision et repasser les documents à l’état « à jour ».',
        })
      }
      if (chapitresManquants.length > 0) {
        recommandations.push({
          priorite: chapitresManquants.length >= 2 ? 'haute' : 'moyenne',
          titre: `Chapitres non couverts — ${code}`,
          detail: `Chapitres attendus non retrouvés dans les extraits du Kit : ${chapitresManquants.join(', ')}.`,
          domaine: code,
          action: 'Compléter les extraits citables ou vérifier la couverture documentaire.',
        })
      }
    }

    if (!surv.recente) {
      recommandations.push({
        priorite: ecartsCritiques > 0 ? 'haute' : surv.moisDepuis !== null && surv.moisDepuis > 24 ? 'haute' : 'moyenne',
        titre: surv.date
          ? `Surveillance ancienne — ${code}`
          : `Aucune surveillance — ${code}`,
        detail: surv.moisDepuis !== null
          ? `Dernière surveillance du domaine ${code} il y a ${surv.moisDepuis} mois (seuil ${SEUIL_SURVEILLANCE_RECENTE_MOIS} mois).`
          : `Aucune surveillance réalisée sur le domaine ${code}.`,
        domaine: code,
        action: `Programmer une surveillance couvrant le domaine ${code}.`,
      })
    }
  }

  const docsObsoletes = documents.filter(d => d.etat === 'obsolete').map(d => ({
    id: d.id, nom: d.nom, reference_base: d.reference_base || '', version: d.version, etat: d.etat,
  }))
  const docsEnRevision = documents.filter(d => d.etat === 'en_revision').map(d => ({
    id: d.id, nom: d.nom, reference_base: d.reference_base || '', version: d.version, etat: d.etat,
  }))
  const docsSansTexte = documentsActifs.filter(d =>
    (d.contenu_complet || '').trim().length < 50 && (d.extraits || []).length === 0,
  ).map(d => ({
    id: d.id, nom: d.nom, reference_base: d.reference_base || '', version: d.version, etat: d.etat,
  }))
  const docsExtraitsPauvres = documentsActifs.filter(d => {
    try { return besoinRegenererExtraits(d) } catch { return false }
  }).map(d => ({
    id: d.id, nom: d.nom, reference_base: d.reference_base || '', version: d.version, etat: d.etat,
  }))

  if (docsObsoletes.length > 0) {
    recommandations.push({
      priorite: 'moyenne',
      titre: `${docsObsoletes.length} document(s) obsolète(s) dans le Kit`,
      detail: docsObsoletes.slice(0, 5).map(d => d.nom || d.reference_base).join(', '),
      action: 'Archiver ou remplacer les documents obsolètes pour éviter des citations erronées.',
    })
  }
  if (docsEnRevision.length > 0) {
    recommandations.push({
      priorite: 'basse',
      titre: `${docsEnRevision.length} document(s) en révision`,
      detail: docsEnRevision.slice(0, 5).map(d => d.nom || d.reference_base).join(', '),
      action: 'Planifier la validation des documents en révision.',
    })
  }
  if (docsSansTexte.length > 0) {
    recommandations.push({
      priorite: 'haute',
      titre: `${docsSansTexte.length} document(s) sans texte exploitable`,
      detail: docsSansTexte.slice(0, 5).map(d => d.nom || d.reference_base).join(', '),
      action: 'Lancer l’extraction OCR/texte pour rendre ces documents interrogeables par le RAG.',
    })
  }
  if (docsExtraitsPauvres.length > 0) {
    recommandations.push({
      priorite: 'moyenne',
      titre: `${docsExtraitsPauvres.length} document(s) avec extraits pauvres`,
      detail: docsExtraitsPauvres.slice(0, 5).map(d => d.nom || d.reference_base).join(', '),
      action: 'Régénérer les extraits citables du document (RAG aveugle sinon).',
    })
  }

  const ecartsSansReference: EcartSansReference[] = ecartsFiltres
    .filter(e => e.statut !== 'cloture')
    .filter(e => !(e.ref_reglementaire || '').trim() || (e.ref_reglementaire || '').trim().length < 3)
    .map(e => {
      const cellule = e.cellule_risque_oaci || ''
      const urgency = cellule && OACI_URGENCY_MAP[cellule]
        ? getOACIRiskLevel(cellule).niveau
        : null
      return {
        ecartId: e.id,
        reference: e.reference || '',
        domaine: e.domaine || '',
        libelle: e.libelle || '',
        niveau: e.niveau_risque || '',
        urgenceOaci: urgency,
      }
    })

  if (ecartsSansReference.length > 0) {
    const urgenceCritique = ecartsSansReference.some(e => e.urgenceOaci === 'critique' || e.niveau === 'critique')
    recommandations.push({
      priorite: urgenceCritique ? 'critique' : 'haute',
      titre: `${ecartsSansReference.length} écart(s) sans référence réglementaire`,
      detail: ecartsSansReference.slice(0, 5).map(e => e.reference || e.ecartId).join(', '),
      action: 'Rattacher chaque écart à une référence du Kit Inspecteur avant transmission.',
    })
  }

  let pointsBloquantsConformite: string[] = []
  if (aerodromeId) {
    try {
      pointsBloquantsConformite = complianceEngine
        .analyser(ecartsFiltres, surveillancesFiltrees, aerodromeId)
        .pointsBloquants
    } catch { pointsBloquantsConformite = [] }
  }

  const nbDomaines = Math.max(1, domaines.length)
  const scoreCouvertureDocumentaire = Math.round(
    (domaines.reduce((s, d) => s + d.tauxDocumentaire, 0) / nbDomaines) * 100,
  )
  const scoreCouvertureSurveillance = Math.round(
    (domaines.filter(d => d.surveillanceRecente).length / nbDomaines) * 100,
  )
  const scoreGlobal = Math.round(
    scoreCouvertureDocumentaire * 0.7 + scoreCouvertureSurveillance * 0.3,
  )

  const recommandationsTriees = recommandations
    .map((r, i) => ({ ...r, _i: i }))
    .sort((a, b) => RANG_PRIORITE[a.priorite] - RANG_PRIORITE[b.priorite] || a._i - b._i)
    .slice(0, 40)
    .map(({ _i, ...r }) => r)

  const synthese = [
    `Couverture documentaire ${scoreCouvertureDocumentaire}%`,
    `couverture de surveillance ${scoreCouvertureSurveillance}%`,
    `${ecartsSansReference.length} écart(s) sans référence`,
    `${docsSansTexte.length} document(s) sans texte`,
    `${recommandationsTriees.length} recommandation(s) priorisée(s).`,
  ].join(' — ')

  return {
    dateAnalyse: new Date(maintenant).toISOString(),
    aerodromeId,
    typeEntite,
    domaines,
    scoreCouvertureDocumentaire,
    scoreCouvertureSurveillance,
    scoreGlobal,
    documentsObsoletes: docsObsoletes,
    documentsEnRevision: docsEnRevision,
    documentsSansTexte: docsSansTexte,
    documentsExtraitsPauvres: docsExtraitsPauvres,
    ecartsSansReference,
    pointsBloquantsConformite,
    recommandations: recommandationsTriees,
    synthese,
  }
}
