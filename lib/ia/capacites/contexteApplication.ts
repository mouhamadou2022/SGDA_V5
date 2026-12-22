// lib/ia/capacites/contexteApplication.ts
// Construit un contexte factuel et compact à partir des données réelles de
// l'application SGDA (aérodromes, profils de risque, écarts, surveillances…)
// pour que le copilote réponde aux questions métier sans exiger de pièce
// jointe ni le mode action. Pur : l'état est passé en paramètre.

import { getSgsMaturiteLabel } from '@/lib/utils'
import { libelleNiveauRisqueEcart } from '@/lib/ecarts/niveauEcart'
import { libelleStatutEcart } from '@/lib/ecarts/statutEcart'

export interface EtatApplicationDonnees {
  aerodromes?: any[]
  profilsRisque?: Record<string, any>
  ecarts?: any[]
  surveillances?: any[]
  plannings?: any[]
  certifications?: any[]
  homologations?: any[]
  evenements?: any[]
  dossiers?: any[]
  formations?: any[]
}

export interface ContexteApplication {
  utilise: boolean
  intention: 'risque' | 'ecarts' | 'surveillance' | 'certification' | 'evenement' | 'dossier' | 'formation' | 'site' | 'general' | 'aucune'
  texte: string
  sources: string[]
}

function normaliser(texte: string): string {
  return String(texte ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

const MOTS_APPLICATION = /\b(aeroports?|aerodromes?|sites?|risques?|scores?|niveaux?|profils?|c1|c2|c3|c4|c5|tendances?|predictions?|ecarts?|pacs?|plans? d action|actions? correctives?|conformites?|surveillances?|inspections?|plannings?|programmes?|certifications?|homologations?|sgs|maturites?|critiques?|eleves?|faibles?|moyens?|priorites?|classements?|situations?|donnees?|preuves?|non conformites?|comparaisons?|comparer?|compare|resumes?|resumer|syntheses?|activites?|etats?|alertes?|dossiers?|evenements?|incidents?|accidents?|formations?|competences?|habilitations?)\b/

export function estQuestionApplication(texte: string): boolean {
  return MOTS_APPLICATION.test(normaliser(texte))
}

const VERBES_ECRITURE = /\b(creer?|ajouter?|modifier?|supprimer?|enregistrer?|proposer?|mettre a jour|mets a jour|cloturer?)\b/
const VERBE_PLANIFICATION = /\b(planifie[rz]?|programme[rz]?)\s+(?:(?:une?|la|le|les|des|du)\s+)?(?:surveillances?|inspections?|missions?|plannings?)\b/

/** Vrai si la demande exige une action/écriture ou une génération de document (garde du chemin données). */
export function estActionApplicative(texte: string): boolean {
  const q = normaliser(texte)
  if (VERBES_ECRITURE.test(q) || VERBE_PLANIFICATION.test(q)) return true
  if (/\b(rediger?|ecrire|ecris|redaction)\b/.test(q)) return true
  if (/\b(preparer?|prepare)\b.{0,30}\b(checklist|surveillance|rapport|briefing)\b/.test(q)) return true
  if (/\b(generer|genere|produire|produis|faire)\b.{0,30}\b(rapport|briefing|pdf|word|lettre|courrier|document|guide|checklist)\b/.test(q)) return true
  if (/\b(rapport|briefing|checklist)\b.{0,20}\b(pdf|word)\b/.test(q)) return true
  if (/\b(export|exporter|exporte|telecharger|telecharge)\b/.test(q)) return true
  return false
}

/**
 * Action outil SGDA réelle : écriture (planning, écart, checklist) ou génération
 * de fichier (PDF/Word/export). Seules ces demandes passent par le mode actions ;
 * la rédaction libre (lettre, note, rapport texte) reste au copilote conseil.
 */
export function estActionOutil(texte: string): boolean {
  const q = normaliser(texte)
  if (VERBES_ECRITURE.test(q) || VERBE_PLANIFICATION.test(q)) return true
  if (/\b(preparer?|prepare)\b.{0,30}\b(checklist|surveillance)\b/.test(q)) return true
  if (/\b(generer|genere|produire|produis|faire)\b.{0,30}\bchecklist\b/.test(q)) return true
  if (/\b(rediger?|redige)\b.{0,30}\b(rapport|briefing|document)\b.{0,40}\b(pdf|word)\b/.test(q)) return true
  if (/\b(generer|genere|produire|produis|exporter?|exporte|telecharger?|telecharge|faire)\b.{0,40}\b(rapport|briefing|document)\b.{0,30}\b(pdf|word)\b/.test(q)) return true
  if (/\b(rapport|briefing|checklist)\b.{0,20}\b(pdf|word)\b/.test(q)) return true
  if (/\b(export|exporter|exporte|telecharger|telecharge)\b/.test(q)) return true
  return false
}

function arrondir(valeur: unknown): number | null {
  const n = Number(valeur)
  return Number.isFinite(n) ? Math.round(n) : null
}

function nomAerodrome(aero: any): string {
  const code = String(aero?.code_oaci || '').trim()
  const nom = String(aero?.nom || '').trim()
  return `${code || '(sans code)'} — ${nom || 'Aérodrome'}`
}

function niveauLisible(valeur: unknown): string {
  if (valeur == null || valeur === '') return 'non évalué'
  return libelleNiveauRisqueEcart(String(valeur))
}

function delaiEcart(e: any): string {
  const brut = e?.delai_pac || e?.delai_regularisation
  if (!brut) return '—'
  const d = new Date(brut)
  return Number.isNaN(d.getTime()) ? String(brut) : d.toLocaleDateString('fr-FR')
}

function rangerParGravite(ecarts: any[]): any[] {
  const rang: Record<string, number> = { critique: 0, eleve: 1, moyen: 2, faible: 3, tres_faible: 4 }
  return [...ecarts].sort((a, b) => (rang[String(a?.niveau_risque || '').toLowerCase()] ?? 9) - (rang[String(b?.niveau_risque || '').toLowerCase()] ?? 9))
}

export function construireContexteApplication(
  question: string,
  etat: EtatApplicationDonnees,
): ContexteApplication {
  const q = normaliser(question)
  if (!q || !estQuestionApplication(question)) {
    return { utilise: false, intention: 'aucune', texte: '', sources: [] }
  }

  const aerodromes = (etat.aerodromes || []).filter(a => a && !a.deleted_at)
  const profils = etat.profilsRisque || {}
  const ecarts = (etat.ecarts || []).filter(e => e && !e.deleted_at)
  const ecartsOuverts = ecarts.filter(e => e.statut !== 'cloture')
  const surveillances = (etat.surveillances || []).filter(s => s && !s.deleted_at)
  const plannings = (etat.plannings || []).filter(p => p && !p.deleted_at)

  const estRisque = /risque|score|niveau|profil|c1|c2|c3|c4|c5|tendance|prediction|critique|eleve|faible|moyen|priorite|classement|surveiller/.test(q)
  const estEcarts = /ecart|pac|action corrective|non conformite|preuve|conformite/.test(q)
  const estSurveillance = /surveillance|inspection|planning|programme|mission|controle/.test(q)
  const estCertification = /certification|homologation|agrement/.test(q)
  const estEvenement = /evenement|incident|accident|collision|incursion|anomalie|peril animalier|fod/.test(q)
  const estDossier = /dossier|dossiers|instruction/.test(q)
  const estFormation = /formation|formations|competence|competences|habilitation|habilite/.test(q)

  const aerodromeCite = aerodromes.find(a => {
    const code = normaliser(a.code_oaci || '')
    if (code && new RegExp(`(^|[^a-z0-9])${code}([^a-z0-9]|$)`).test(q)) return true
    const mots = normaliser(a.nom || '').split(' ').filter(m => m.length >= 4 && !['aeroport', 'aerodrome', 'international', 'national'].includes(m))
    return mots.length > 0 && mots.some(m => q.includes(m))
  })

  let intention: ContexteApplication['intention'] = 'general'
  if (aerodromeCite) intention = 'site'
  if (estEcarts) intention = 'ecarts'
  if (estSurveillance) intention = 'surveillance'
  if (estCertification) intention = 'certification'
  if (estEvenement) intention = 'evenement'
  if (estDossier) intention = 'dossier'
  if (estFormation) intention = 'formation'
  if (estRisque) intention = 'risque'
  if (aerodromeCite && !estEcarts && !estSurveillance && !estCertification && !estEvenement && !estDossier && !estFormation) intention = 'site'

  const lignes: string[] = []
  const sources: string[] = []
  const maintenant = new Date().toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

  lignes.push(`Snapshot SGDA du ${maintenant}. Ces données proviennent de l'application ; ne les invente pas et cite les codes OACI et chiffres exacts.`)

  if (aerodromes.length > 0) {
    sources.push(`Aérodromes SGDA (${aerodromes.length})`)
    const nbProfils = aerodromes.filter(a => profils[a.id]).length
    if (nbProfils > 0) sources.push(`Profils de risque (${nbProfils})`)
    const enrichis = aerodromes.map(a => {
      const p = profils[a.id] || null
      const ouverts = ecartsOuverts.filter(e => e.aerodrome_id === a.id)
      return {
        a,
        p,
        score: p ? arrondir(p.score_global) : null,
        ouverts: ouverts.length,
        critiques: ouverts.filter(e => e.niveau_risque === 'critique').length,
      }
    }).sort((x, y) => (x.score ?? 999) - (y.score ?? 999))

    if (estRisque || intention === 'general' || intention === 'site') {
      lignes.push(`\nAÉRODROMES ET PROFILS DE RISQUE (${enrichis.length} site(s), triés du plus risqué au moins risqué) :`)
      for (const { a, p, score, ouverts, critiques } of enrichis) {
        const c1 = arrondir(p?.c1)
        const c2 = arrondir(p?.c2)
        const c3 = arrondir(p?.c3)
        const c4 = arrondir(p?.c4)
        const c5 = arrondir(p?.c5)
        const maturite = c1 != null && a.statut_sgs !== 'non_applicable' ? ` (${getSgsMaturiteLabel(c1)})` : ''
        const profilTxt = p
          ? `score ${score ?? 'N/A'}/100, niveau ${niveauLisible(p.niveau)}, tendance ${p.tendance || 'stable'}; C1 ${c1 ?? 'N/A'}${maturite}, C2 ${c2 ?? 'N/A'}, C3 ${c3 ?? 'N/A'}, C4 ${c4 ?? 'N/A'}, C5 ${c5 ?? 'N/A'}`
          : 'profil de risque non calculé'
        const marque = aerodromeCite && a.id === aerodromeCite.id ? ' [SITE CIBLÉ]' : ''
        lignes.push(`- ${nomAerodrome(a)} (${a.region || 'région non précisée'}, ${a.type || 'type non précisé'})${marque} : ${profilTxt} ; écarts ouverts ${ouverts} dont critiques ${critiques}.`)
      }
    }

    if (aerodromeCite && !estRisque && !estEcarts) {
      const p = profils[aerodromeCite.id]
      lignes.push(`\nDÉTAIL DU SITE CIBLÉ : ${nomAerodrome(aerodromeCite)} — région ${aerodromeCite.region || '—'}, type ${aerodromeCite.type || '—'}, SGS ${aerodromeCite.statut_sgs || '—'}. Profil : ${p ? `score ${arrondir(p.score_global)}/100, niveau ${niveauLisible(p.niveau)}, tendance ${p.tendance || 'stable'}` : 'non calculé'}.`)
    }
  }

  if (estEcarts || intention === 'ecarts') {
    if (ecarts.length > 0) {
      sources.push(`Écarts SGDA (${ecarts.length})`)
      const parSite = new Map<string, { total: number; critiques: number }>()
      for (const e of ecartsOuverts) {
        const st = parSite.get(e.aerodrome_id) || { total: 0, critiques: 0 }
        st.total++
        if (e.niveau_risque === 'critique') st.critiques++
        parSite.set(e.aerodrome_id, st)
      }
      lignes.push(`\nÉCARTS OUVERTS (${ecartsOuverts.length}) :`)
      for (const [aerodromeId, st] of parSite.entries()) {
        const aero = aerodromes.find(a => a.id === aerodromeId)
        lignes.push(`- ${aero ? nomAerodrome(aero) : aerodromeId} : ${st.total} ouvert(s), ${st.critiques} critique(s).`)
      }
      const top = rangerParGravite(ecartsOuverts).slice(0, 12)
      if (top.length > 0) {
        lignes.push('Principaux écarts ouverts (les plus graves) :')
        for (const e of top) {
          const aero = aerodromes.find(a => a.id === e.aerodrome_id)
          lignes.push(`- ${aero?.code_oaci || '—'} | ${e.reference || 'sans réf.'} | ${String(e.libelle || '').replace(/<[^>]+>/g, ' ').slice(0, 160)} | niveau ${niveauLisible(e.niveau_risque)} | statut ${libelleStatutEcart(e.statut)} | délai ${delaiEcart(e)}`)
        }
      }
    } else {
      lignes.push('\nAucun écart enregistré dans l’application.')
    }
  }

  if (estSurveillance || intention === 'surveillance') {
    const statuts = new Map<string, number>()
    for (const s of surveillances) statuts.set(s.statut || '?', (statuts.get(s.statut || '?') || 0) + 1)
    sources.push(`Surveillances SGDA (${surveillances.length})`)
    lignes.push(`\nSURVEILLANCES (${surveillances.length}) : ${[...statuts.entries()].map(([s, n]) => `${s} ${n}`).join(', ') || 'aucune'}.`)
    const recentes = [...surveillances].sort((a, b) => new Date(b.date_debut || 0).getTime() - new Date(a.date_debut || 0).getTime()).slice(0, 8)
    for (const s of recentes) {
      const aero = aerodromes.find(a => a.id === s.aerodrome_id)
      lignes.push(`- ${aero?.code_oaci || '—'} | ${s.type || '—'} | ${s.date_debut || '—'} → ${s.date_fin || '—'} | statut ${s.statut || '—'} | score ${arrondir(s.score_global) ?? 'N/A'}`)
    }
    if (plannings.length > 0) {
      lignes.push(`PLANNINGS : ${plannings.length} entrée(s), dont ${plannings.filter(p => p.statut === 'planifiee').length} planifiée(s) et ${plannings.filter(p => p.est_proposition).length} proposition(s).`)
    }
  }

  if (estCertification || intention === 'certification') {
    const veutCertification = /certification/.test(q)
    const veutHomologation = /homologation/.test(q)
    const certsSite = (etat.certifications || []).filter(c => !aerodromeCite || c.aerodrome_id === aerodromeCite.id)
    const homosSite = (etat.homologations || []).filter(h => !aerodromeCite || h.aerodrome_id === aerodromeCite.id)
    const certs = veutHomologation && !veutCertification ? [] : certsSite
    const homos = veutCertification && !veutHomologation ? [] : homosSite
    const siteLabel = aerodromeCite ? `${aerodromeCite.code_oaci} — ${aerodromeCite.nom}` : null
    if (certs.length > 0 || homos.length > 0) {
      sources.push(`Certifications/Homologations SGDA (${certs.length + homos.length})`)
      lignes.push(`\nCERTIFICATIONS / HOMOLOGATIONS${siteLabel ? ` — ${siteLabel}` : ''} :`)
      for (const c of certs) {
        const aero = aerodromes.find(a => a.id === c.aerodrome_id)
        const ref = c.reference ? `, réf. ${c.reference}` : ''
        const phase = c.phase_active ? `, phase ${c.phase_active}` : ''
        const numero = c.numero_cert ? `, n° ${c.numero_cert}` : ''
        lignes.push(`- ${aero?.code_oaci || '—'} (certification${ref}) : ${c.statut_global || c.statut || '—'}${phase}${numero}${c.date_delivrance ? `, délivrée ${String(c.date_delivrance).slice(0, 10)}` : ''}${c.date_expiration ? `, expiration ${String(c.date_expiration).slice(0, 10)}` : ''}`)
      }
      for (const h of homos) {
        const aero = aerodromes.find(a => a.id === h.aerodrome_id)
        const ref = h.reference ? `, réf. ${h.reference}` : ''
        const phase = h.phase_active ? `, phase ${h.phase_active}` : ''
        const numero = h.numero_decision ? `, n° ${h.numero_decision}` : ''
        lignes.push(`- ${aero?.code_oaci || '—'} (homologation${ref}) : ${h.statut_global || h.statut || '—'}${phase}${numero}${h.date_delivrance ? `, délivrée ${String(h.date_delivrance).slice(0, 10)}` : ''}${h.date_expiration ? `, expiration ${String(h.date_expiration).slice(0, 10)}` : ''}`)
      }
    } else if (siteLabel) {
      const libelle = veutHomologation && !veutCertification
        ? "l'homologation"
        : veutCertification && !veutHomologation
          ? 'la certification'
          : "la certification ou l'homologation"
      lignes.push(`\nCERTIFICATIONS / HOMOLOGATIONS — ${siteLabel} : aucune donnée enregistrée dans le snapshot SGDA pour ${libelle}. Ne pas attribuer les données d'un autre site à ${aerodromeCite?.code_oaci || 'ce site'}.`)
    }
  }

  if (estEvenement || intention === 'evenement') {
    const evenements = (etat.evenements || []).filter(e => e && !e.deleted_at
      && (!aerodromeCite || e.aerodrome_id === aerodromeCite.id))
    if (evenements.length > 0) {
      sources.push(`Événements de sécurité SGDA (${evenements.length})`)
      const parGravite = new Map<string, number>()
      for (const e of evenements) {
        const g = String(e.gravite || 'inconnu').toLowerCase()
        parGravite.set(g, (parGravite.get(g) || 0) + 1)
      }
      lignes.push(`\nÉVÉNEMENTS DE SÉCURITÉ (${evenements.length}) : ${[...parGravite.entries()].map(([g, n]) => `${libelleNiveauRisqueEcart(g)} ${n}`).join(', ')}.`)
      const recents = [...evenements]
        .sort((a, b) => new Date(b.date || b.created_at || 0).getTime() - new Date(a.date || a.created_at || 0).getTime())
        .slice(0, 8)
      for (const e of recents) {
        const aero = aerodromes.find(a => a.id === e.aerodrome_id)
        lignes.push(`- ${aero?.code_oaci || '—'} | ${e.reference || 'sans réf.'} | ${e.type || '—'} | gravité ${libelleNiveauRisqueEcart(e.gravite)} | statut ${e.statut || '—'} | date ${String(e.date || '—').slice(0, 10)} | ${String(e.localisation || '—').slice(0, 120)}`)
      }
    }
  }

  if (estDossier || intention === 'dossier') {
    const dossiers = (etat.dossiers || []).filter(d => d && d.statut !== 'archive'
      && (!aerodromeCite || d.aerodrome_id === aerodromeCite.id))
    if (dossiers.length > 0) {
      sources.push(`Dossiers techniques SGDA (${dossiers.length})`)
      const statuts = new Map<string, number>()
      for (const d of dossiers) statuts.set(d.statut || '?', (statuts.get(d.statut || '?') || 0) + 1)
      lignes.push(`\nDOSSIERS TECHNIQUES ACTIFS (${dossiers.length}) : ${[...statuts.entries()].map(([s, n]) => `${s} ${n}`).join(', ')}.`)
      const top = [...dossiers]
        .sort((a, b) => String(a.date_limite || '9999').localeCompare(String(b.date_limite || '9999')))
        .slice(0, 10)
      for (const d of top) {
        const aero = aerodromes.find(a => a.id === d.aerodrome_id)
        lignes.push(`- ${d.reference || 'sans réf.'} | ${String(d.titre || 'Dossier').slice(0, 120)} | ${d.categorie || '—'} | statut ${d.statut || '—'} | progression ${arrondir(d.progression) ?? 0}% | échéance ${String(d.date_limite || '—').slice(0, 10)}${aero ? ` | ${aero.code_oaci}` : ''}`)
      }
    }
  }

  if (estFormation || intention === 'formation') {
    const formations = (etat.formations || []).filter(f => f && !f.deleted_at)
    if (formations.length > 0) {
      sources.push(`Formations SGDA (${formations.length})`)
      const planifiees = formations.filter(f => f.statut === 'planifiee').length
      const terminees = formations.filter(f => f.statut === 'terminee').length
      lignes.push(`\nFORMATIONS (${formations.length}) : ${planifiees} planifiée(s), ${terminees} terminée(s).`)
      for (const f of formations.slice(0, 8)) {
        lignes.push(`- ${f.reference || '—'} | ${String(f.titre || '').slice(0, 100)} | ${f.type || '—'} | ${String(f.date || '—').slice(0, 10)} | statut ${f.statut || '—'} | domaines ${(f.domaines || []).join(', ') || '—'} | ${Array.isArray(f.participants) ? f.participants.length : 0} participant(s)`)
      }
    }
  }

  // Site ciblé : toujours rappeler ses écarts ouverts récents même si la question est « risque ».
  if (aerodromeCite) {
    const ecartsSite = rangerParGravite(ecartsOuverts.filter(e => e.aerodrome_id === aerodromeCite.id)).slice(0, 8)
    if (ecartsSite.length > 0) {
      lignes.push(`\nÉCARTS OUVERTS DU SITE CIBLÉ ${aerodromeCite.code_oaci || ''} :`)
      for (const e of ecartsSite) {
        lignes.push(`- ${e.reference || 'sans réf.'} | ${String(e.libelle || '').replace(/<[^>]+>/g, ' ').slice(0, 150)} | niveau ${niveauLisible(e.niveau_risque)} | statut ${libelleStatutEcart(e.statut)} | délai ${delaiEcart(e)}`)
      }
    }
  }

  const texte = lignes.join('\n').trim()
  return {
    utilise: texte.length > 0 && (
      aerodromes.length > 0
      || ecarts.length > 0
      || surveillances.length > 0
      || (etat.evenements?.length ?? 0) > 0
      || (etat.dossiers?.length ?? 0) > 0
      || (etat.formations?.length ?? 0) > 0
    ),
    intention,
    texte,
    sources,
  }
}
