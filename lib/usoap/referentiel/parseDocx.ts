// lib/usoap/referentiel/parseDocx.ts
// Parseur déterministe du référentiel officiel OACI (DOCX) : lit les tableaux
// Word (domaines, amendements, PQ) sans IA et conserve les textes verbatim.

import { unzipSync } from 'fflate'
import { EC_CODES, USOAP_NB_PQ_AGA_2024, normaliserCodeEc, type EcCode } from '@/lib/usoap/constantes'

export interface PqImportee {
  numero: string
  question_texte: string
  directives_texte: string
  references_oaci: string
  ppq: boolean
  ec_code: EcCode | null
  ec_brut: string
  ordre: number
  empreinte: string
}

export interface AmendementImporte {
  pq_ancien_numero: string | null
  pq_nouveau_numero: string | null
  type_amendement: string
  description: string
}

export interface DomaineNombrePq {
  code: string
  nombre: number
}

export interface RapportControleReferentiel {
  valide: boolean
  tableaux_trouves: number
  nb_pq_attendues: number
  nb_pq_trouvees: number
  nb_pq_uniques: number
  nb_ppq: number
  repartition_ec: Record<string, number>
  repartition_domaines: DomaineNombrePq[]
  nb_amendements: number
  doublons: string[]
  champs_manquants: Array<{ numero: string; champs: string[] }>
  ec_inconnues: Array<{ numero: string; valeur: string }>
  erreurs: string[]
  avertissements: string[]
}

export interface ResultatParsingReferentiel {
  domaine: string
  edition_code: string
  revision: string
  domaines: DomaineNombrePq[]
  amendements: AmendementImporte[]
  pq: PqImportee[]
  rapport: RapportControleReferentiel
  tableaux_bruts: { domaines: string[][]; amendements: string[][]; pq: string[][] }
}

function decoderXml(texte: string): string {
  return String(texte || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
}

function texteNoeud(xml: string): string {
  const morceaux: string[] = []
  for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)) {
    morceaux.push(m[1])
  }
  return decoderXml(morceaux.join(''))
}

export function extraireLignesTableau(tableXml: string): string[][] {
  const lignes: string[][] = []
  for (const tr of tableXml.matchAll(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g)) {
    const cellules: string[] = []
    for (const tc of tr[0].matchAll(/<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g)) {
      // Un paragraphe = un saut de ligne logique dans la cellule.
      const paragraphes: string[] = []
      for (const p of tc[0].matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)) {
        const t = texteNoeud(p[0]).trim()
        if (t) paragraphes.push(t)
      }
      cellules.push(paragraphes.join('\n').trim())
    }
    if (cellules.some(c => c.length > 0)) lignes.push(cellules)
  }
  return lignes
}

export function extraireTableauxDocx(xmlDocument: string): string[][][] {
  const tableaux: string[][][] = []
  for (const m of xmlDocument.matchAll(/<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>/g)) {
    tableaux.push(extraireLignesTableau(m[0]))
  }
  return tableaux
}

function empreinteContenu(question: string, directives: string, reference: string): string {
  // Empreinte déterministe simple (FNV-1a 32 bits + longueurs), suffisante pour
  // détecter les doublons internes sans dépendance crypto côté parser.
  const s = `${question}\u0000${directives}\u0000${reference}`
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return `${h.toString(16).padStart(8, '0')}-${s.length}`
}

function normaliserEntete(v: string): string {
  return v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Reconnaît « N° de PQ », « No de PQ », « No. de PQ » ou « Numéro de PQ ». */
function estEnteteNoPq(v: string): boolean {
  const n = normaliserEntete(v)
  return /^n\s*[°o]\.?\s*de\s*pq/.test(n) || /^numero\s+(?:de\s+)?pq/.test(n)
}

function analyserDomaines(lignes: string[][]): DomaineNombrePq[] {
  const resultat: DomaineNombrePq[] = []
  if (!lignes.some(l => l.some(c => /nombre de pq/i.test(c)) || l.some(c => /^domaine$/i.test(c.trim())))) {
    return resultat
  }
  for (const ligne of lignes) {
    const code = (ligne[1] || ligne[0] || '').trim().toUpperCase()
    const nombreBrut = (ligne[2] || ligne[ligne.length - 1] || '').replace(/\s/g, '')
    if (/^[A-Z]{3}$/.test(code) && /^\d+$/.test(nombreBrut)) {
      resultat.push({ code, nombre: Number(nombreBrut) })
    }
  }
  return resultat
}

function analyserAmendements(lignes: string[][]): AmendementImporte[] {
  const idxEntete = lignes.findIndex(l => l.some(estEnteteNoPq) && l.some(c => /type.*amendement/i.test(c)))
  if (idxEntete < 0) return []
  const idxSousEntete = lignes.findIndex((l, i) => i > idxEntete && l.some(c => /^nouvelle$/i.test(c.trim())))
  const debut = idxSousEntete >= 0 ? idxSousEntete + 1 : idxEntete + 1
  const typesColonnes: Map<number, string> = new Map()
  if (idxSousEntete >= 0) {
    lignes[idxSousEntete].forEach((c, i) => {
      const n = normaliserEntete(c)
      if (n === 'nouvelle') typesColonnes.set(i, 'Nouvelle')
      else if (n === 'revisee') typesColonnes.set(i, 'Révisée')
      else if (n === 'supprimee') typesColonnes.set(i, 'Supprimée')
      else if (n === 'combinee') typesColonnes.set(i, 'Combinée')
      else if (n === 'aucune modification') typesColonnes.set(i, 'Aucune modification')
    })
  }
  const resultat: AmendementImporte[] = []
  for (const ligne of lignes.slice(debut)) {
    const ancien = (ligne[0] || '').trim()
    const nouveau = (ligne[1] || '').trim()
    if (!/^\d+\.\d+$/.test(ancien) && !/^\d+\.\d+$/.test(nouveau)) continue
    let type = ''
    if (typesColonnes.size > 0) {
      for (const [col, label] of typesColonnes) {
        if ((ligne[col] || '').includes('✔') || (ligne[col] || '').toLowerCase().includes('x')) {
          type = label
          break
        }
      }
    }
    if (!type) {
      const candidat = ligne.slice(2).find(c => /^(nouvelle|révisée|revisee|supprimée|supprimee|combinée|combinee|aucune modification)/i.test(c.trim()))
      type = candidat ? candidat.trim() : ''
    }
    const description = [...ligne].reverse().find(c => c.trim().length > 0 && !c.includes('✔')
      && !/^\d+\.\d+$/.test(c.trim()) && normaliserEntete(c) !== normaliserEntete(type)) || ''
    resultat.push({
      pq_ancien_numero: ancien || null,
      pq_nouveau_numero: nouveau || null,
      type_amendement: type || 'Non précisé',
      description: description.trim(),
    })
  }
  return resultat
}

function analyserPq(lignes: string[][]): PqImportee[] {
  const idxEntete = lignes.findIndex(l =>
    l.some(c => /question de protocole/i.test(c)) && l.some(estEnteteNoPq))
  if (idxEntete < 0) return []
  const entete = lignes[idxEntete].map(normaliserEntete)
  const colQuestion = entete.findIndex(h => h.includes('question de protocole'))
  const colDirectives = entete.findIndex(h => h.includes('directives pour l'))
  const colReference = entete.findIndex(h => h.includes('reference oaci'))
  const colPpq = entete.findIndex(h => h === 'ppq')
  const colEc = entete.findIndex(h => h === 'ec')
  const colNumero = entete.findIndex(h => estEnteteNoPq(h))
  const resultat: PqImportee[] = []
  let ordre = 0
  for (const ligne of lignes.slice(idxEntete + 1)) {
    const numero = (ligne[colNumero >= 0 ? colNumero : 0] || '').trim()
    if (!/^\d+\.\d+$/.test(numero)) continue
    ordre += 1
    const question = (ligne[colQuestion >= 0 ? colQuestion : 1] || '').trim()
    const directives = (ligne[colDirectives >= 0 ? colDirectives : 2] || '').trim()
    const reference = (ligne[colReference >= 0 ? colReference : 3] || '').trim()
    const ppqBrut = (ligne[colPpq >= 0 ? colPpq : 4] || '').trim()
    const ecBrut = (ligne[colEc >= 0 ? colEc : 5] || '').trim()
    resultat.push({
      numero,
      question_texte: question,
      directives_texte: directives,
      references_oaci: reference,
      ppq: normaliserEntete(ppqBrut) === 'oui',
      ec_code: normaliserCodeEc(ecBrut),
      ec_brut: ecBrut,
      ordre,
      empreinte: empreinteContenu(question, directives, reference),
    })
  }
  return resultat
}

function construireRapport(
  domaines: DomaineNombrePq[],
  amendements: AmendementImporte[],
  pq: PqImportee[],
  tableauxTrouves: number,
  attendues: number,
): RapportControleReferentiel {
  const erreurs: string[] = []
  const avertissements: string[] = []
  const compteur = new Map<string, number>()
  for (const p of pq) compteur.set(p.numero, (compteur.get(p.numero) || 0) + 1)
  const doublons = [...compteur.entries()].filter(([, n]) => n > 1).map(([n]) => n)
  const champsManquants: Array<{ numero: string; champs: string[] }> = []
  const ecInconnues: Array<{ numero: string; valeur: string }> = []
  const repartitionEc: Record<string, number> = {}
  let nbPpq = 0
  for (const p of pq) {
    const manquants: string[] = []
    if (!p.question_texte) manquants.push('question')
    if (!p.directives_texte) manquants.push('directives')
    if (!p.references_oaci) manquants.push('reference_oaci')
    if (!p.ec_code) {
      manquants.push('ec')
      ecInconnues.push({ numero: p.numero, valeur: p.ec_brut })
    }
    if (manquants.length > 0) champsManquants.push({ numero: p.numero, champs: manquants })
    if (p.ppq) nbPpq += 1
    if (p.ec_code) repartitionEc[p.ec_code] = (repartitionEc[p.ec_code] || 0) + 1
  }
  if (tableauxTrouves < 3) erreurs.push(`3 tableaux attendus, ${tableauxTrouves} trouvé(s)`)
  if (pq.length !== attendues) erreurs.push(`Nombre de PQ: ${pq.length} trouvée(s), ${attendues} attendue(s)`)
  if (doublons.length > 0) erreurs.push(`Numéros de PQ en doublon: ${doublons.join(', ')}`)
  if (champsManquants.length > 0) erreurs.push(`${champsManquants.length} PQ avec champ(s) obligatoire(s) manquant(s)`)
  if (ecInconnues.length > 0) erreurs.push(`${ecInconnues.length} code(s) EC non reconnu(s)`)
  if (domaines.length > 0) {
    const aga = domaines.find(d => d.code === 'AGA')
    if (!aga || aga.nombre !== attendues) {
      erreurs.push(`Tableau des domaines: AGA=${aga?.nombre ?? 'absent'}, attendu ${attendues}`)
    }
  } else {
    avertissements.push('Tableau récapitulatif des domaines absent ou non reconnu')
  }
  for (const ec of EC_CODES) {
    if (!repartitionEc[ec]) avertissements.push(`Aucune PQ pour ${ec}`)
  }
  if (nbPpq === 0) avertissements.push('Aucune PQ PPQ identifiée')
  return {
    valide: erreurs.length === 0,
    tableaux_trouves: tableauxTrouves,
    nb_pq_attendues: attendues,
    nb_pq_trouvees: pq.length,
    nb_pq_uniques: compteur.size,
    nb_ppq: nbPpq,
    repartition_ec: repartitionEc,
    repartition_domaines: domaines,
    nb_amendements: amendements.length,
    doublons,
    champs_manquants: champsManquants,
    ec_inconnues: ecInconnues,
    erreurs,
    avertissements,
  }
}

export function analyserXmlReferentiel(
  xmlDocument: string,
  options?: { domaine?: string; editionCode?: string; revision?: string; attendues?: number },
): ResultatParsingReferentiel {
  const tableaux = extraireTableauxDocx(xmlDocument)
  let domaines: DomaineNombrePq[] = []
  let amendements: AmendementImporte[] = []
  let pq: PqImportee[] = []
  let brutsDomaines: string[][] = []
  let brutsAmendements: string[][] = []
  let brutsPq: string[][] = []

  for (const lignes of tableaux) {
    if (lignes.some(l => l.some(c => /question de protocole/i.test(c)))) {
      pq = analyserPq(lignes)
      brutsPq = lignes
    } else if (lignes.some(l => l.some(c => /type.*amendement/i.test(c)))) {
      amendements = analyserAmendements(lignes)
      brutsAmendements = lignes
    } else if (lignes.some(l => l.some(c => /nombre de pq/i.test(c)))) {
      domaines = analyserDomaines(lignes)
      brutsDomaines = lignes
    }
  }

  const attendues = options?.attendues ?? USOAP_NB_PQ_AGA_2024
  const rapport = construireRapport(domaines, amendements, pq, tableaux.length, attendues)
  return {
    domaine: (options?.domaine || 'AGA').toUpperCase(),
    edition_code: options?.editionCode || '2024',
    revision: options?.revision || 'Révision 2',
    domaines,
    amendements,
    pq,
    rapport,
    tableaux_bruts: { domaines: brutsDomaines, amendements: brutsAmendements, pq: brutsPq },
  }
}

export function parseReferentielDocx(
  buffer: Uint8Array | Buffer,
  options?: { domaine?: string; editionCode?: string; revision?: string; attendues?: number },
): ResultatParsingReferentiel {
  const archive = unzipSync(new Uint8Array(buffer))
  const fichier = archive['word/document.xml']
  if (!fichier) {
    throw new Error('DOCX invalide : word/document.xml introuvable.')
  }
  const xml = typeof TextDecoder !== 'undefined'
    ? new TextDecoder('utf-8').decode(fichier)
    : Buffer.from(fichier).toString('utf8')
  return analyserXmlReferentiel(xml, options)
}
