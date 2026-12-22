// lib/usoap/exports/service.ts
// Exports USOAP : PDF, Word (DOCX), Excel (XLSX) et ZIP construits sans
// dépendance externe (fflate déjà présent). Stockage privé bucket
// usoap-evidence, modes travail (avertissements, éléments non validés) et
// validé (éléments validés uniquement, lacunes signalées).

import crypto from 'crypto'
import { unzipSync, zipSync, strToU8 } from 'fflate'
import type { SupabaseClient } from '@supabase/supabase-js'
import { journaliserAudit, emettreEvenement } from '@/lib/usoap/audit'
import { ErreurUsoap, type ActeurUsoap } from '@/lib/usoap/types'
import { BUCKET_USOAP, televerserObjetPrive } from '@/lib/usoap/documents/service'
import { dossierPq } from '@/lib/usoap/preuves/service'
import { resoudreCycleSituation, chargerCockpitPac, chargerDetailEc } from '@/lib/usoap/cockpit/service'
import { listerEvaluations } from '@/lib/usoap/evaluations/service'
import { calculerEtatEi } from '@/lib/usoap/ei/service'
import { EC_LIBELLES } from '@/lib/usoap/constantes'

export type FormatExport = 'pdf' | 'docx' | 'xlsx' | 'zip'
export type TypeExport = 'dossier_pq' | 'dossier_cycle' | 'synthese_pac' | 'rapport_evaluation' | 'archive_preuves' | 'tableau_bord'

export function sha256Bytes(bytes: Uint8Array): string {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

function escXml(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

function sanitizeTexte(v: unknown): string {
  const s = typeof v === 'string' ? v : (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
}

function nomFichierSecurise(nom: string): string {
  const base = sanitizeTexte(nom).replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
  return base || 'export'
}

function colLettre(idx: number): string {
  let n = idx + 1
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

// ---------- XLSX minimal (inline strings, sans dépendance) ----------
export function construireXlsx(feuilles: Array<{ nom: string; lignes: unknown[][] }>): Uint8Array {
  const noms = feuilles.map((f, i) => (f.nom || `Feuille${i + 1}`).replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31) || `Feuille${i + 1}`)
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${feuilles.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}
</Types>`
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${noms.map((n, i) => `<sheet name="${escXml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
</workbook>`
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${noms.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}
</Relationships>`

  const entries: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rels),
    'xl/workbook.xml': strToU8(workbook),
    'xl/_rels/workbook.xml.rels': strToU8(workbookRels),
  }
  feuilles.forEach((f, i) => {
    const lignesXml = (f.lignes ?? []).map((ligne, rIdx) => {
      const cellules = (ligne ?? []).map((val, cIdx) => {
        const ref = `${colLettre(cIdx)}${rIdx + 1}`
        if (val === null || val === undefined || val === '') return ''
        if (typeof val === 'number' && Number.isFinite(val)) return `<c r="${ref}"><v>${val}</v></c>`
        if (typeof val === 'boolean') return `<c r="${ref}" t="b"><v>${val ? 1 : 0}</v></c>`
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escXml(String(val)).slice(0, 32767)}</t></is></c>`
      }).join('')
      return `<row r="${rIdx + 1}">${cellules}</row>`
    }).join('')
    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>${lignesXml}</sheetData>
</worksheet>`
    entries[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheet)
  })
  return zipSync(entries, { level: 6 })
}

// ---------- DOCX minimal ----------
export function construireDocx(titre: string, lignes: string[]): Uint8Array {
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  const paragraphes = [
    `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t xml:space="preserve">${escXml(titre)}</w:t></w:r></w:p>`,
    ...lignes.map(l => l === ''
      ? '<w:p/>'
      : `<w:p><w:r><w:rPr>${/^[A-Z0-9][^a-z]{0,80}$/.test(l) ? '<w:b/>' : ''}<w:sz w:val="20"/></w:rPr><w:t xml:space="preserve">${escXml(l)}</w:t></w:r></w:p>`),
  ].join('')
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>${paragraphes}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`
  return zipSync({
    '[Content_Types].xml': strToU8(contentTypes),
    '_rels/.rels': strToU8(rels),
    'word/document.xml': strToU8(document),
  }, { level: 6 })
}

// ---------- PDF minimal (Helvetica, texte simple, paginé) ----------
export function construirePdf(titre: string, lignes: string[]): Uint8Array {
  const maxLignesParPage = 48
  const toutes = [titre, '', ...lignes]
  const pages: string[][] = []
  for (let i = 0; i < toutes.length; i += maxLignesParPage) pages.push(toutes.slice(i, i + maxLignesParPage))
  if (pages.length === 0) pages.push([''])

  const objets: string[] = []
  const addObj = (contenu: string): number => {
    objets.push(contenu)
    return objets.length
  }
  const catalogId = addObj('<< /Type /Catalog /Pages 2 0 R >>')
  const pagesId = addObj('') // rempli après
  const fontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  const pageIds: number[] = []
  for (const page of pages) {
    const lignesPdf = page.map((l, idx) => {
      const y = 800 - idx * 15
      const txt = sanitizeTexte(l).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
      return `BT /F1 ${idx === 0 ? 14 : 9} Tf 40 ${y} Td (${txt.slice(0, 160)}) Tj ET`
    }).join('\n')
    const stream = `q\n${lignesPdf}\nQ`
    const contentId = addObj(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`)
    const pageId = addObj(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`)
    pageIds.push(pageId)
  }
  objets[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`

  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'
  const offsets: number[] = [0]
  objets.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'))
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`
  })
  const xrefPos = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objets.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`
  return new Uint8Array(Buffer.from(pdf, 'latin1'))
}

export function construireZip(fichiers: Array<{ nom: string; contenu: Uint8Array }>): Uint8Array {
  const entries: Record<string, Uint8Array> = {}
  for (const f of fichiers) entries[f.nom] = f.contenu
  return zipSync(entries, { level: 6 })
}

function csvEchapper(v: unknown): string {
  const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
  if (/[",;\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

interface ContenuExport {
  titre: string
  avertissements: string[]
  feuilles: Array<{ nom: string; lignes: unknown[][] }>
  lignes: string[]
}

async function dataUrlToBuffer(url: string): Promise<{ buffer: Uint8Array; mime: string; nom: string } | null> {
  try {
    if (url.startsWith('data:')) {
      const m = url.match(/^data:([^;]+);base64,(.*)$/)
      if (!m) return null
      return { buffer: new Uint8Array(Buffer.from(m[2], 'base64')), mime: m[1], nom: 'source' }
    }
    return null
  } catch {
    return null
  }
}

export async function construireContenuExport(
  client: SupabaseClient,
  params: { typeExport: TypeExport; mode: 'travail' | 'valide'; perimetre: Record<string, any> },
): Promise<ContenuExport> {
  const { typeExport, mode, perimetre } = params
  const avertissements: string[] = []
  if (mode === 'travail') {
    avertissements.push('DOCUMENT DE TRAVAIL — preuves et éléments non validés inclus ; ne constitue pas une position officielle.')
  } else {
    avertissements.push('DOCUMENT VALIDÉ — seuls les éléments validés sont inclus ; les lacunes sont explicitement signalées.')
  }
  const feuilles: Array<{ nom: string; lignes: unknown[][] }> = []
  const lignes: string[] = []
  const addLig = (s = '') => lignes.push(s)
  const titreHeader = (t: string) => {
    addLig('')
    addLig(t.toUpperCase())
    addLig('='.repeat(Math.min(80, t.length)))
  }

  if (typeExport === 'dossier_pq') {
    const pqId = perimetre.pq_id || perimetre.pqId
    if (!pqId) throw new ErreurUsoap('Export dossier_pq : pq_id requis.', 400, 'PQ_ID_REQUIS')
    const dossier = await dossierPq(client, pqId, { editionId: perimetre.edition_id || null })
    const pq = dossier.pq as any
    const version = pq.version
    let preuves = dossier.rubriques.flatMap((r: any) => r.preuves.map((p: any) => ({ ...p, rubrique: r.code, rubrique_libelle: r.libelle })))
    if (mode === 'valide') {
      const exclues = preuves.filter((p: any) => p.etat_validation !== 'validee').length
      preuves = preuves.filter((p: any) => p.etat_validation === 'validee')
      if (exclues > 0) avertissements.push(`${exclues} preuve(s) non validée(s) exclue(s) du mode validé.`)
    }
    const titre = `Dossier de preuves PQ ${version?.numero_affiche || pq.code_canonique || pqId}`
    addLig(titre)
    addLig(`Généré le ${new Date().toISOString()} — mode ${mode}`)
    avertissements.forEach(a => addLig(`AVERTISSEMENT : ${a}`))
    titreHeader('Question')
    addLig(version?.question_texte || '(texte indisponible)')
    titreHeader('Directives')
    addLig(version?.directives_texte || '')
    addLig(`Références OACI : ${version?.references_oaci || 'N/D'}`)
    addLig(`Critère (EC) : ${version?.ec_code || 'N/D'} — ${EC_LIBELLES[version?.ec_code as keyof typeof EC_LIBELLES] || ''}`)
    addLig(`PPQ : ${version?.ppq ? 'Oui' : 'Non'}`)
    titreHeader('Couverture des 10 rubriques')
    for (const r of dossier.rubriques as any[]) {
      addLig(`${r.code} — ${r.libelle} : ${r.nb_preuves_validees} preuve(s) validée(s) / ${r.nb_preuves} liée(s)`)
    }
    titreHeader('Preuves localisées')
    if (preuves.length === 0) addLig('Aucune preuve liée (lacune).')
    preuves.forEach((p: any, i: number) => {
      addLig(`${i + 1}. [${p.rubrique}] ${p.nature} / ${p.pertinence} — état : ${p.etat_validation}`)
      addLig(`   Document : ${p.document?.titre || p.document_id || 'N/D'} — localisation : ${p.localisation_texte || 'N/D'}`)
      if (p.extrait_texte) addLig(`   Extrait : ${String(p.extrait_texte).slice(0, 300)}`)
    })
    const vers = dossier.rubriques.map((r: any) => [r.code, r.libelle, r.nb_preuves, r.nb_preuves_validees])
    feuilles.push({ nom: 'Rubriques', lignes: [['Code', 'Rubrique', 'Preuves liées', 'Preuves validées'], ...vers] })
    feuilles.push({
      nom: 'Preuves',
      lignes: [
        ['Rubrique', 'Nature', 'Pertinence', 'État', 'Document', 'Localisation', 'Extrait'],
        ...preuves.map((p: any) => [p.rubrique, p.nature, p.pertinence, p.etat_validation, p.document?.titre || '', p.localisation_texte || '', p.extrait_texte || '']),
      ],
    })
    return { titre, avertissements, feuilles, lignes }
  }

  const cycle = await resoudreCycleSituation(client, perimetre.cycle_id || perimetre.cycleId || null)
  if (!cycle) throw new ErreurUsoap('Aucun cycle USOAP disponible pour cet export.', 404, 'CYCLE_INTROUVABLE')

  if (typeExport === 'rapport_evaluation') {
    const evals = await listerEvaluations(client, { cycleId: cycle.id })
    const retenues = mode === 'valide'
      ? evals.filter((e: any) => e.etat_cycle_vie === 'valide' || e.etat_cycle_vie === 'a_reviser')
      : evals
    const ei = await calculerEtatEi(client, { cycleId: cycle.id, editionId: String(cycle.edition_id) })
    const titre = `Rapport d'évaluation interne AERORISQ — cycle ${cycle.code}`
    addLig(titre)
    addLig(`Cycle : ${cycle.code} — ${cycle.libelle}`)
    addLig(`Édition du référentiel : ${cycle.code_edition || ''} ${cycle.revision || ''}`)
    addLig(`Mode : ${mode}`)
    avertissements.forEach(a => addLig(`AVERTISSEMENT : ${a}`))
    titreHeader('Estimation interne AERORISQ — non officielle OACI')
    addLig(`EI interne domaine : ${ei.interne?.domaine?.valeur ?? 'N/D'} % (couverture ${ei.interne?.domaine?.taux_couverture ?? 'N/D'} %)`)
    addLig(`Formule : EI = (PQ satisfaisantes / PQ applicables) × 100`)
    addLig(`Population : ${ei.interne?.domaine?.details?.population ?? 0} PQ, applicables : ${ei.interne?.domaine?.nb_applicables ?? 0}`)
    for (const [ec, snap] of Object.entries(ei.interne?.par_ec || {})) {
      addLig(`  ${ec} — ${EC_LIBELLES[ec as keyof typeof EC_LIBELLES] || ''} : ${(snap as any)?.valeur ?? 'N/D'} %`)
    }
    titreHeader('Évaluations internes')
    for (const e of retenues as any[]) {
      addLig(`- PQ ${e.pq_id} : ${e.statut_interne} (validé : ${e.statut_interne_valide ?? 'non'}) — ${e.etat_cycle_vie}${e.a_reviser ? ' [À RÉVISER : ' + (e.motif_a_reviser || '') + ']' : ''}`)
      if (e.justification) addLig(`  Justification : ${e.justification}`)
    }
    feuilles.push({ nom: 'EI interne', lignes: [['Portée', 'Valeur', 'Couverture', 'Satisfaisantes', 'Applicables', 'Étiquette'], ['domaine', ei.interne?.domaine?.valeur, ei.interne?.domaine?.taux_couverture, ei.interne?.domaine?.nb_satisfaisantes, ei.interne?.domaine?.nb_applicables, 'Estimation interne AERORISQ — non officielle OACI']] })
    feuilles.push({
      nom: 'Évaluations',
      lignes: [['PQ', 'Statut interne', 'Statut validé', 'État', 'À réviser', 'Justification'],
        ...(retenues as any[]).map(e => [e.pq_id, e.statut_interne, e.statut_interne_valide || '', e.etat_cycle_vie, e.a_reviser ? 'oui' : 'non', e.justification || ''])],
    })
    void cycle
    return { titre, avertissements, feuilles, lignes }
  }

  const cockpit = await chargerCockpitPac(client, { cycleId: cycle.id })
  const titreMap: Record<string, string> = {
    dossier_cycle: `Dossier de cycle USOAP CMA — ${cycle.code}`,
    synthese_pac: `Synthèse des PAC OACI — cycle ${cycle.code}`,
    archive_preuves: `Archive des preuves — cycle ${cycle.code}`,
    tableau_bord: `Tableau de bord USOAP AGA — cycle ${cycle.code}`,
  }
  const titre = titreMap[typeExport] || `Export USOAP — ${cycle.code}`
  addLig(titre)
  addLig(`Cycle : ${cycle.code} — ${cycle.libelle} (${cycle.statut})`)
  addLig(`Édition : ${cycle.code_edition || ''} ${cycle.revision || ''}`)
  addLig(`Période : ${cycle.date_ouverture || '?'} → ${cycle.date_cloture || 'en cours'}`)
  addLig(`Généré le ${new Date().toISOString()} — mode ${mode}`)
  avertissements.forEach(a => addLig(`AVERTISSEMENT : ${a}`))

  if (cockpit.compteurs) {
    titreHeader('EI — séparation officiel / interne')
    const off = cockpit.ei?.officiel?.domaine
    const int = cockpit.ei?.interne?.domaine
    addLig(`EI officiel OACI (domaine AGA) : ${off ? `${off.valeur ?? 'N/D'} %` : 'Non disponible — aucun résultat officiel validé'}`)
    addLig(`EI interne estimé AERORISQ (non officiel) : ${int ? `${int.valeur ?? 'N/D'} % (couverture ${int.taux_couverture ?? 'N/D'} %)` : 'N/D'}`)
    titreHeader('Synthèse PAC')
    const c = cockpit.compteurs as any
    addLig(`Total PAC : ${c.total_pac} — non soumis : ${c.non_soumis} — soumis : ${c.soumis} — acceptés OACI : ${c.acceptes} — retournés complément : ${c.retourne_complement} — en retard : ${c.en_retard}`)
    addLig(`Mise en œuvre démontrée : ${c.mise_en_oeuvre_demontree} — efficacité vérifiée : ${c.efficacite_verifiee} — déficience résolue (interne) : ${c.deficience_resolue}`)
    addLig(`Déficiences : ${c.deficiences_total} — résolues internes : ${c.deficiences_resolues_internes} — résolues confirmées OACI : ${c.deficiences_resolues_officielles}`)
    titreHeader('Taux (numérateur / dénominateur visibles)')
    for (const t of Object.values(cockpit.taux as Record<string, any>)) {
      addLig(`${t.libelle} : ${t.valeur ?? 'N/D'} % (${t.numerateur}/${t.denominateur}) — ${t.formule}`)
    }
    const lignesPac = [['Référence', 'Titre', 'EC principal', 'Soumission OACI', 'Mise en œuvre', 'Échéance', 'Étape atteinte']]
    for (const p of cockpit.pacs as any[]) {
      if (mode === 'valide' && p.statut_mise_en_oeuvre === 'annule') continue
      lignesPac.push([p.reference, p.titre, p.ec_principal, p.statut_soumission_oaci, p.statut_mise_en_oeuvre, p.echeance_cible || '', p.etape_courante || ''])
    }
    feuilles.push({ nom: 'PAC', lignes: lignesPac })
    feuilles.push({
      nom: 'Indicateurs',
      lignes: [['Indicateur', 'Valeur', 'Numérateur', 'Dénominateur', 'Formule', 'Badge'],
        ...Object.values(cockpit.taux as Record<string, any>).map(t => [t.libelle, t.valeur, t.numerateur, t.denominateur, t.formule, t.badge])],
    })
    const graphes = cockpit.graphiques as any
    if (graphes) {
      feuilles.push({ nom: 'PAC par EC', lignes: [['EC', 'Total', 'Planifié', 'En cours', 'Déclaré réalisé', 'Démontré', 'Efficacité vérifiée', 'Déficience résolue'], ...graphes.barres_par_ec.map((r: any) => [r.ec, r.total, r.planifie, r.en_cours, r.declare_realise, r.mise_en_oeuvre_demontree, r.efficacite_verifiee, r.deficience_resolue])] })
      feuilles.push({ nom: 'Déficiences par EC', lignes: [['EC', 'Total', 'Résolues internes', 'Résolues OACI', 'Persistantes'], ...graphes.comparatif_ec.map((r: any) => [r.ec, r.total, r.resolues_internes, r.resolues_officielles, r.persistantes])] })
    }
    if (typeExport === 'dossier_cycle') {
      titreHeader('Déficiences')
      for (const d of cockpit.deficiences as any[]) {
        addLig(`- [${d.ec_code}] ${d.libelle} — statut interne : ${d.statut_interne}, officiel : ${d.statut_officiel}`)
      }
      titreHeader('Missions')
      for (const m of cockpit.missions as any[]) {
        addLig(`- ${m.type_mission === 'full_scope' ? 'Full Scope' : 'ICVM'} : ${m.titre} (${m.statut}) ${m.date_debut || ''} → ${m.date_fin || ''} ${m.reference_oaci ? '— réf. ' + m.reference_oaci : ''}`)
      }
      feuilles.push({ nom: 'Déficiences', lignes: [['EC', 'Libellé', 'Statut interne', 'Statut officiel', 'Date identification'], ...(cockpit.deficiences as any[]).map(d => [d.ec_code, d.libelle, d.statut_interne, d.statut_officiel, d.date_identification || ''])] })
      feuilles.push({ nom: 'Missions', lignes: [['Type', 'Titre', 'Statut', 'Début', 'Fin', 'Référence OACI'], ...(cockpit.missions as any[]).map(m => [m.type_mission, m.titre, m.statut, m.date_debut || '', m.date_fin || '', m.reference_oaci || ''])] })
    }
    if (typeExport === 'archive_preuves') {
      titreHeader('Preuves')
      const { data: preuves } = await client.from('usoap_preuves').select('*, document:usoap_documents(id, titre, type_document, reference)').is('deleted_at', null)
      const retenues = mode === 'valide' ? (preuves ?? []).filter((p: any) => p.etat_validation === 'validee') : (preuves ?? [])
      for (const p of retenues as any[]) {
        addLig(`- [${p.etat_validation}] ${p.nature}/${p.pertinence} — doc. : ${p.document?.titre || p.document_id || 'N/D'} — localisation : ${p.localisation_texte || 'N/D'}`)
      }
      feuilles.push({ nom: 'Preuves', lignes: [['État', 'Nature', 'Pertinence', 'Document', 'Localisation', 'Extrait', 'Date'], ...(retenues as any[]).map(p => [p.etat_validation, p.nature, p.pertinence, p.document?.titre || '', p.localisation_texte || '', p.extrait_texte || '', p.date_preuve || ''])] })
    }
  }
  return { titre, avertissements, feuilles, lignes }
}

export async function creerEtGenererExport(
  client: SupabaseClient,
  params: {
    typeExport: TypeExport
    format: FormatExport
    mode?: 'travail' | 'valide'
    perimetre?: Record<string, any>
    acteur: ActeurUsoap
  },
) {
  const mode = params.mode || 'travail'
  const perimetre = params.perimetre || {}
  const { data: row, error } = await client
    .from('usoap_exports')
    .insert({
      type_export: params.typeExport,
      format: params.format,
      mode,
      perimetre,
      statut: 'en_attente',
      genere_par: params.acteur.userId,
    })
    .select('*')
    .single()
  if (error || !row) throw new ErreurUsoap(`Création de l'export impossible : ${error?.message}`, 500)
  try {
    const resultat = await genererExport(client, { exportId: row.id, acteur: params.acteur })
    return resultat
  } catch (err) {
    await client.from('usoap_exports').update({
      statut: 'echec',
      metadata: { erreur: (err as Error).message },
      termine_le: new Date().toISOString(),
    }).eq('id', row.id)
    throw err
  }
}

export async function genererExport(
  client: SupabaseClient,
  params: { exportId: string; acteur?: ActeurUsoap | null },
) {
  const { data: row } = await client.from('usoap_exports').select('*').eq('id', params.exportId).maybeSingle()
  if (!row) throw new ErreurUsoap('Export introuvable.', 404, 'EXPORT_INTROUVABLE')
  await client.from('usoap_exports').update({ statut: 'en_cours' }).eq('id', row.id)
  const contenu = await construireContenuExport(client, {
    typeExport: row.type_export as TypeExport,
    mode: row.mode as 'travail' | 'valide',
    perimetre: row.perimetre || {},
  })
  let fichier: Uint8Array
  if (row.format === 'xlsx') {
    fichier = construireXlsx(contenu.feuilles.length > 0 ? contenu.feuilles : [{ nom: 'Rapport', lignes: contenu.lignes.map(l => [l]) }])
  } else if (row.format === 'pdf') {
    fichier = construirePdf(contenu.titre, contenu.lignes)
  } else if (row.format === 'docx') {
    fichier = construireDocx(contenu.titre, contenu.lignes)
  } else {
    const fichiers: Array<{ nom: string; contenu: Uint8Array }> = [
      { nom: 'manifeste.json', contenu: strToU8(JSON.stringify({ titre: contenu.titre, type_export: row.type_export, mode: row.mode, perimetre: row.perimetre, avertissements: contenu.avertissements, genere_le: new Date().toISOString() }, null, 2)) },
      { nom: 'rapport.txt', contenu: strToU8(contenu.lignes.join('\r\n')) },
      { nom: 'donnees.csv', contenu: strToU8(contenu.feuilles.flatMap(f => [`# ${f.nom}`, ...f.lignes.map(l => l.map(csvEchapper).join(';'))]).join('\r\n')) },
    ]
    if (row.type_export === 'archive_preuves') {
      const { data: preuves } = await client
        .from('usoap_preuves')
        .select('document_id, document:usoap_documents(fichier_nom, version_courante_id)')
        .is('deleted_at', null)
      const docs = new Map<string, any>()
      for (const p of preuves ?? []) if (p.document_id && p.document) docs.set(p.document_id, p.document)
      let i = 0
      for (const [docId, doc] of docs) {
        if (!doc.version_courante_id) continue
        const { data: v } = await client.from('usoap_document_versions').select('fichier_path, fichier_nom').eq('id', doc.version_courante_id).maybeSingle()
        if (!v?.fichier_path) continue
        const { data: blob } = await client.storage.from(BUCKET_USOAP).download(v.fichier_path)
        if (!blob) continue
        i += 1
        fichiers.push({ nom: `documents/${String(i).padStart(2, '0')}-${nomFichierSecurise(v.fichier_nom || doc.fichier_nom || docId)}`, contenu: new Uint8Array(await blob.arrayBuffer()) })
      }
    }
    fichier = construireZip(fichiers)
  }
  const empreinte = sha256Bytes(fichier)
  const ext = row.format
  const nomFichier = `${nomFichierSecurise(row.type_export)}-${row.mode}-${new Date().toISOString().slice(0, 10)}.${ext}`
  const chemin = `exports/${row.id}/${Date.now()}-${nomFichier}`
  const mime = ext === 'pdf' ? 'application/pdf'
    : ext === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    : ext === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    : 'application/zip'
  await televerserObjetPrive(client, chemin, fichier, mime)
  const metadata = {
    avertissements: contenu.avertissements,
    mode: row.mode,
    type_export: row.type_export,
    formule_ei: 'EI = (PQ satisfaisantes / PQ applicables) × 100',
  }
  const { data: maj, error } = await client
    .from('usoap_exports')
    .update({
      statut: 'termine',
      fichier_path: chemin,
      fichier_nom: nomFichier,
      taille: fichier.length,
      sha256: empreinte,
      termine_le: new Date().toISOString(),
      metadata,
    })
    .eq('id', row.id)
    .select('*')
    .single()
  if (error || !maj) throw new ErreurUsoap(`Finalisation de l'export impossible : ${error?.message}`, 500)
  await journaliserAudit(client, {
    acteur: params.acteur ?? null,
    action: 'generation_export',
    entiteType: 'export',
    entiteId: row.id,
    apres: { type_export: row.type_export, format: row.format, mode: row.mode, taille: fichier.length, sha256: empreinte },
  })
  await emettreEvenement(client, {
    cycleId: row.perimetre?.cycle_id || row.perimetre?.cycleId || null,
    typeEvenement: 'export_genere',
    entiteType: 'export',
    entiteId: row.id,
    payload: { type_export: row.type_export, format: row.format, mode: row.mode },
    acteur: params.acteur ?? null,
  })
  return maj
}

export async function listerExports(client: SupabaseClient, limite = 50) {
  const { data, error } = await client
    .from('usoap_exports')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(Math.max(1, Math.min(200, limite)))
  if (error) throw new ErreurUsoap(`Lecture des exports impossible : ${error.message}`, 500)
  return data ?? []
}

export async function telechargerExport(client: SupabaseClient, exportId: string, acteur?: ActeurUsoap | null) {
  const { data: row } = await client.from('usoap_exports').select('*').eq('id', exportId).maybeSingle()
  if (!row) throw new ErreurUsoap('Export introuvable.', 404, 'EXPORT_INTROUVABLE')
  if (row.statut !== 'termine' || !row.fichier_path) {
    throw new ErreurUsoap(`Export non disponible (statut : ${row.statut}).`, 409, 'EXPORT_NON_TERMINE')
  }
  const { data: signed, error } = await client.storage.from(BUCKET_USOAP).createSignedUrl(row.fichier_path, 300)
  if (error || !signed) throw new ErreurUsoap(`Lien de téléchargement impossible : ${error?.message}`, 500)
  await journaliserAudit(client, {
    acteur: acteur ?? null,
    action: 'telechargement_export',
    entiteType: 'export',
    entiteId: exportId,
    apres: { fichier_nom: row.fichier_nom, format: row.format },
  })
  return { url: signed.signedUrl, fichier_nom: row.fichier_nom, format: row.format, sha256: row.sha256, expire_secondes: 300, export: row }
}

export { unzipSync, dataUrlToBuffer }
