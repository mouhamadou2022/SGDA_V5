// lib/checklistDomainMapping.ts
// Classement déterministe d'un item de checklist vers un domaine de
// surveillance (OPS, PHY, SLI, RA, OLS, ELEC, MFP, COP, SGS).
//
// Les références seules ne suffisent pas : les documents ANACIM réutilisent
// parfois IT1/IT2 pour des chapitres différents selon la famille (HMG AD vs
// héliplateforme), et les imports Word contiennent des numéros OCR
// (IT05, IT06…). On combine donc le contexte du document, la référence et
// les mots-clés métier de la question.
//
// Module pur, sans I/O, utilisé par le parseur d'import et par le script de
// remise à plat des templates existants.

import { retirerDiacritiques } from './domaines'

export type ContexteMappingDomaine =
  | 'aerodrome_hmg'
  | 'heli_hmg'
  | 'heli_qsc'
  | 'it_limitation'
  | 'it_ra'
  | 'it_reseaux'
  | 'it_sli'
  | 'sop_exploitation'
  | 'cop'
  | 'qsc_cert'
  | 'qsc_generic'
  | 'sgs'
  | 'validation_site'

export interface ItemPourMappingDomaine {
  numero?: string
  point_verification?: string
  description?: string
  reference_reglementaire?: string
  reference_ras14?: string
  domaine?: string
  categorie?: string
}

interface ContexteTemplatePourMapping {
  code?: string
  type?: string
  typeEntite?: string
  nomFichier?: string
}

const norm = (s: unknown): string => retirerDiacritiques(String(s ?? '').toLowerCase()).trim()
const refNorm = (s: unknown): string => norm(s).replace(/\s+/g, '')

function contient(texte: string, ...mots: string[]): boolean {
  return mots.some(m => texte.includes(m))
}

function motifRef(ref: string, prefixe: string): boolean {
  return new RegExp(`^${prefixe}(?:[.\\-_]|$)`).test(ref) || ref === prefixe
}

function chapitreNumerique(ref: string, prefixe: string): string | null {
  if (!ref.startsWith(prefixe)) return null
  const reste = ref.slice(prefixe.length)
  if (!reste.startsWith('.')) return ''
  const m = reste.slice(1).match(/^(\d+)/)
  return m ? m[1] : ''
}

/** Domaine principal déduit du contexte, de la référence puis des mots-clés. */
export function devinerDomaineItem(
  item: ItemPourMappingDomaine,
  contexte: ContexteMappingDomaine,
): string {
  const numero = refNorm(item.numero)
  const question = norm(item.point_verification || item.description || '')
  const reference = norm(
    [item.reference_reglementaire, item.reference_ras14].filter(Boolean).join(' '),
  )
  const texte = `${question} ${reference}`
  const domaineActuel = String(item.domaine || item.categorie || '').toUpperCase()

  if (contexte === 'sgs') return 'SGS'
  if (contexte === 'cop') return 'COP'
  if (contexte === 'validation_site') return 'OPS'

  // QSC_CERT : les domaines déjà posés par l'import/édition sont conservés.
  // Seules les sections personnalisées (dom-…) sont ventilées par mots-clés.
  if (contexte === 'qsc_cert') {
    if (domaineActuel && ['OPS', 'COP', 'SLI', 'PHY', 'RA', 'OLS', 'ELEC', 'MFP', 'SGS'].includes(domaineActuel)) {
      return domaineActuel
    }
    // Sections personnalisées (dom-…) : seuls les items de compétence /
    // formation relèvent de COP ; les informations générales restent OPS.
    if (['QSC10', 'QSC11', 'QSC43'].includes(numero.toUpperCase())) return 'COP'
    return 'OPS'
  }

  if (contexte === 'it_limitation') {
    if (numero.startsWith('it1.2') || /obstacle|servitude/.test(texte)) return 'OLS'
    return 'PHY'
  }
  if (contexte === 'it_ra') {
    if (numero.startsWith('sop5.2')) return 'SLI'
    if (numero.startsWith('sop5.4')) return 'PHY'
    if (numero.startsWith('it4') || numero.startsWith('sop5.3')) return 'RA'
    return classerParMotsCles(texte, 'RA')
  }
  if (contexte === 'it_reseaux') return classerParMotsCles(texte, 'ELEC')
  if (contexte === 'it_sli') return 'SLI'

  if (contexte === 'aerodrome_hmg') {
    // Chapitres du document Checklist HMG AD (IT1..IT4, puis SOP00/1/2).
    if (motifRef(numero, 'it1')) return 'PHY'
    if (motifRef(numero, 'it2')) return 'OLS'
    if (numero.startsWith('it3.1') || numero.startsWith('it3.2')) return 'MFP'
    if (numero.startsWith('it3.3')) return 'ELEC'
    if (numero.startsWith('it3.4')) return 'OPS'
    if (motifRef(numero, 'it4')) return 'SLI'
    if (numero.startsWith('sop00') || numero.startsWith('sop0')) {
      if (/\bformations?\b|\bcompetences?\b|\bcompetent\w*\b|\bqualification\w*\b|\bhabilitation\w*\b/.test(texte)) return 'COP'
    }
    if (numero.startsWith('sop2.4')) return 'SLI'
    if (numero.startsWith('sop2.5') || numero.startsWith('sop2.7')) return 'PHY'
    if (numero.startsWith('sop2.12')) return 'RA'
    if (numero.startsWith('sop2.13')) return 'OLS'
    // Numéros OCR isolés du document HMG AD.
    if (numero.startsWith('it05')) return classerParMotsCles(texte, 'MFP')
    if (numero.startsWith('it06')) return classerParMotsCles(texte, 'ELEC')
    if (numero.startsWith('it07')) return classerParMotsCles(texte, 'MFP')
    if (numero.startsWith('it08')) return classerParMotsCles(texte, 'OPS')
    if (numero.startsWith('it09')) return 'OPS'
    if (numero.startsWith('it10')) return classerParMotsCles(texte, 'SLI')
    if (/^it1[1-8]/.test(numero)) return 'OPS'
    if (numero.startsWith('sop001') || numero.startsWith('sop002') ||
        numero.startsWith('sop003') || numero.startsWith('sop004')) return 'COP'
    if (numero.startsWith('sop2.')) {
      const parMots = classerParMotsCles(texte, '')
      if (parMots) return parMots
      return 'OPS'
    }
    if (numero.startsWith('sop1')) {
      const parMots = classerParMotsCles(texte, '')
      if (parMots) return parMots
      return 'OPS'
    }
    return classerParMotsCles(texte, 'OPS')
  }

  if (contexte === 'heli_hmg') {
    // Références du document d'inspection technique héliplateforme.
    if (motifRef(numero, 'it1')) return 'OPS'
    if (motifRef(numero, 'it2')) return 'PHY'
    if (motifRef(numero, 'it4')) return 'OLS'
    if (motifRef(numero, 'it5')) return classerParMotsCles(texte, 'MFP')
    if (motifRef(numero, 'it6')) {
      if (/processus|gestion des situations d'urgence/.test(texte)) return 'OPS'
      return 'SLI'
    }
    if (numero.startsWith('it07')) return 'MFP'
    if (numero.startsWith('it08')) return 'MFP'
    if (numero.startsWith('it09')) return 'MFP'
    if (numero.startsWith('it10')) return 'MFP'
    if (numero.startsWith('it11')) return 'PHY'
    return classerParMotsCles(texte, 'OPS')
  }

  if (contexte === 'heli_qsc') {
    // QSC_HELI_SURFACE : numérotation IT historique + libellés métier.
    if (/incendie|sauvetage|moyens d'intervention/.test(texte)) return 'SLI'
    if (/marque|balise|lumineu|feu|projecteur|indicateur|signalisation|panneau|aide visuelle/.test(texte)) return 'MFP'
    if (/obstacle|limitation|servitude/.test(texte)) return 'OLS'
    if (motifRef(numero, 'it2') || numero.startsWith('it03') || numero.startsWith('it04') ||
        numero.startsWith('it05') || numero.startsWith('it06') || numero.startsWith('it07')) {
      return 'PHY'
    }
    if (numero.startsWith('it08') || numero.startsWith('it13')) return 'MFP'
    if (numero.startsWith('it3.2')) return 'MFP'
    if (numero.startsWith('it4.3')) return 'SLI'
    if (numero.startsWith('it10') || numero.startsWith('it11')) return 'SLI'
    if (motifRef(numero, 'it1')) return 'OPS'
    return classerParMotsCles(texte, 'PHY')
  }

  if (contexte === 'sop_exploitation') {
    // Chapitres du document SOP_CHKLIST PROCEDURE EXPLOITATION.
    if (numero.startsWith('sop2.4')) return 'SLI'
    if (numero.startsWith('sop2.5.3') || numero.startsWith('sop2.5.4') && /aide visuelle/.test(texte)) return 'MFP'
    if (numero.startsWith('sop2.5')) return 'PHY'
    if (numero.startsWith('sop2.12')) return 'RA'
    if (numero.startsWith('sop2.13')) return 'OLS'
    if (numero.startsWith('sop2.7')) {
      const parMots = classerParMotsCles(texte, '')
      if (parMots === 'MFP' || parMots === 'ELEC' || parMots === 'SLI') return parMots
      return 'PHY'
    }
    if (numero.startsWith('sop2.6')) {
      const parMots = classerParMotsCles(texte, '')
      if (parMots === 'MFP' || parMots === 'ELEC' || parMots === 'SLI') return parMots
      return 'OPS'
    }
    const parMots = classerParMotsCles(texte, '')
    if (parMots) return parMots
    return 'OPS'
  }

  // Fallback générique.
  if (domaineActuel && ['OPS', 'COP', 'SLI', 'PHY', 'RA', 'OLS', 'ELEC', 'MFP', 'SGS'].includes(domaineActuel)) {
    const parMots = classerParMotsCles(texte, '')
    if (parMots) return parMots
    return domaineActuel
  }
  return classerParMotsCles(texte, 'OPS')
}

function classerParMotsCles(texte: string, defaut: string): string {
  if (!texte) return defaut
  if (/\b(incendie|sauvetage|rff|sslia|mousse)\b|agent extincteur|lutte contre le feu/.test(texte)) return 'SLI'
  if (/\b(peril animalier|animalier|faune|oiseaux|wildlife)\b|risque aviaire/.test(texte)) return 'RA'
  if (/\bobstacles?\b|\bservitudes?\b|surface de limitation|limitation des obstacles/.test(texte)) return 'OLS'
  if (/\bre[sz]eaux? electriques?\b|alimentation electrique|centrale electrique|groupe electrogene|energie de reserve|panne de la source|systeme electrique|\bonduleurs?\b/.test(texte)) return 'ELEC'
  if (/\bmarquage\b|\bmarques?\b|\bbalisage\b|\bfeux\b|aides? visuelles?|indicateur visuel|dispositif lumineux|\bprojecteurs?\b|\bpanneaux?\b|signalisation lumineuse/.test(texte)) return 'MFP'
  if (/\bformations?\b|\bcompetences?\b|\bcompetent\w*\b|\bqualification\w*\b|\bhabilitation\w*\b|remise a niveau/.test(texte)) return 'COP'
  return defaut
}

/** Déduit le contexte de classement à partir de l'identité du template. */
export function contexteDepuisTemplate(info: ContexteTemplatePourMapping): ContexteMappingDomaine {
  const code = String(info.code || '').toUpperCase()
  const type = String(info.type || '').toUpperCase()
  const nom = norm(info.nomFichier || '')
  const entite = String(info.typeEntite || '').toLowerCase()

  if (type === 'SGS' || code.startsWith('SGS_')) return 'sgs'
  if (type === 'COP' || code.startsWith('COP_')) return 'cop'
  if (type === 'VALIDATION_SITE' || code.startsWith('VS_')) return 'validation_site'
  if (code === 'QSC_CERT' || code === 'QSC_HELI_SURFACE') {
    return code === 'QSC_CERT' ? 'qsc_cert' : 'heli_qsc'
  }
  if (code === 'QSC_HMG' || /\bhmg ad\b|\bhmg aero\b/.test(nom)) return 'aerodrome_hmg'
  if (type === 'HMG') {
    return entite === 'helistation' || /heli/.test(nom) || /heli/.test(code.toLowerCase())
      ? 'heli_hmg'
      : 'aerodrome_hmg'
  }
  if (type === 'IT') {
    const codeLower = code.toLowerCase()
    if (/obstacle/.test(codeLower) || /obstacle/.test(nom)) return 'it_limitation'
    if (/reseau|electri/.test(codeLower) || /reseau|electri/.test(nom)) return 'it_reseaux'
    if (/(^|[_\s])ra($|[_\s])/.test(codeLower) || /animalier/.test(codeLower) || /animalier|(^|[_\s])ra($|[_\s])/.test(nom)) return 'it_ra'
    if (/sli|sauvetage|incendie/.test(codeLower) || /sli|sauvetage|incendie/.test(nom)) return 'it_sli'
    return 'it_limitation'
  }
  if (type === 'SOP') return 'sop_exploitation'
  if (code.startsWith('QSC_')) return 'qsc_generic'
  return 'qsc_generic'
}
