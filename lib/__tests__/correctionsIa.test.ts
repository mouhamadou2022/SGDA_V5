// lib/__tests__/correctionsIa.test.ts
// Mémoire des corrections validées : enregistrement contrôlé, rôles,
// validation/rejet admin, sélection pertinente et format few-shot.

import {
  basculerCorrectionIaAdmin,
  chargerMemoireCorrections,
  enregistrerCorrectionIa,
  ErreurCorrectionIa,
  formaterBlocCorrections,
  hacherCorrectionIa,
  listerCorrectionsIaAdmin,
  selectionnerCorrectionsPertinentes,
  type CorrectionIa,
} from '../ia/corrections/memoireCorrections'

type Ligne = Record<string, any>

function creerAdminMemoire() {
  const tables: Record<string, Ligne[]> = { ia_corrections: [], ia_corrections_audit: [] }
  let sequence = 0
  const maintenant = () => new Date().toISOString()

  function executer(etat: any) {
    const table = tables[etat.table] ?? (tables[etat.table] = [])
    if (etat.mode === 'insert') {
      const lignes = Array.isArray(etat.lignes) ? etat.lignes : [etat.lignes]
      for (const l of lignes) table.push({ id: `id-${++sequence}`, created_at: maintenant(), ...l })
      return { data: null, error: null }
    }
    if (etat.mode === 'upsert') {
      const lignes = Array.isArray(etat.lignes) ? etat.lignes : [etat.lignes]
      let dernier: Ligne | null = null
      for (const l of lignes) {
        const existant = table.find(r => r.module === l.module && r.texte_hash === l.texte_hash)
        if (existant) {
          Object.assign(existant, l)
          dernier = existant
        } else {
          const cree = { id: `id-${++sequence}`, created_at: maintenant(), ...l }
          table.push(cree)
          dernier = cree
        }
      }
      return { data: etat.unique ? dernier : [dernier], error: null }
    }
    let cibles = table.filter(l => etat.filtres.every(([type, col, val]: any[]) => {
      if (type === 'eq') return l[col] === val
      if (type === 'neq') return l[col] !== val
      return true
    }))
    if (etat.mode === 'update') {
      for (const l of cibles) Object.assign(l, etat.patch)
      return { data: null, error: null }
    }
    if (etat.mode === 'delete') {
      const ids = new Set(cibles.map(l => l.id))
      tables[etat.table] = table.filter(l => !ids.has(l.id))
      return { data: null, error: null }
    }
    if (etat.tri) {
      const { colonne, ascendant } = etat.tri
      cibles = [...cibles].sort((a, b) => (a[colonne] < b[colonne] ? -1 : a[colonne] > b[colonne] ? 1 : 0) * (ascendant ? 1 : -1))
    }
    if (typeof etat.limite === 'number') cibles = cibles.slice(0, etat.limite)
    return { data: etat.unique ? (cibles[0] ?? null) : cibles, error: null }
  }

  const admin = {
    from(table: string) {
      const etat: any = { table, mode: 'select', filtres: [] }
      const builder: Record<string, any> = {}
      builder.select = () => builder
      builder.insert = (lignes: Ligne | Ligne[]) => { etat.mode = 'insert'; etat.lignes = lignes; return builder }
      builder.upsert = (lignes: Ligne | Ligne[]) => { etat.mode = 'upsert'; etat.lignes = lignes; return builder }
      builder.update = (patch: Ligne) => { etat.mode = 'update'; etat.patch = patch; return builder }
      builder.delete = () => { etat.mode = 'delete'; return builder }
      builder.eq = (c: string, v: unknown) => { etat.filtres.push(['eq', c, v]); return builder }
      builder.neq = (c: string, v: unknown) => { etat.filtres.push(['neq', c, v]); return builder }
      builder.order = (c: string, o?: { ascending?: boolean }) => { etat.tri = { colonne: c, ascendant: o?.ascending !== false }; return builder }
      builder.limit = (n: number) => { etat.limite = n; return builder }
      builder.single = () => { etat.unique = true; return builder }
      builder.maybeSingle = () => { etat.unique = true; return builder }
      builder.then = (resolve: (v: any) => unknown, reject: (e: unknown) => unknown) =>
        Promise.resolve(executer(etat)).then(resolve, reject)
      return builder
    },
  }
  return { admin: admin as any, tables }
}

const acteurInspector = { userId: 'user-insp', role: 'inspector' }
const acteurAdmin = { userId: 'user-admin', role: 'admin' }

const correctionGott = {
  question: 'Où en est l’homologation de GOTT ?',
  reponseIa: 'Aucune homologation GOGG est archivée.',
  correction: 'Pour GOTT, aucune homologation n’est enregistrée. Ne pas citer GOGG ni GOBD.',
  aerodromeId: 'aero-gott',
  contexte: { source: 'copilote_inspecteur' },
}

describe('corrections IA — apprentissage contrôlé', () => {
  test('enregistre une correction validée par un inspecteur et audite la création', async () => {
    const { admin, tables } = creerAdminMemoire()
    const c = await enregistrerCorrectionIa(admin, acteurInspector, correctionGott)
    expect(c.statut).toBe('validee')
    expect(c.question).toContain('homologation de GOTT')
    expect(c.correction).toContain('aucune homologation')
    expect(c.texte_hash).toBe(hacherCorrectionIa('agent-copilote', 'copilote', correctionGott.question))
    expect(tables.ia_corrections).toHaveLength(1)
    expect(tables.ia_corrections_audit[0]).toMatchObject({ action: 'creation', role: 'inspector' })
  })

  test('refuse les rôles non autorisés (DG, exploitant) et les corrections vides', async () => {
    const { admin } = creerAdminMemoire()
    await expect(enregistrerCorrectionIa(admin, { userId: 'dg', role: 'dg_anacim' }, correctionGott))
      .rejects.toBeInstanceOf(ErreurCorrectionIa)
    await expect(enregistrerCorrectionIa(admin, { userId: 'op', role: 'focal_operator' }, correctionGott))
      .rejects.toMatchObject({ code: 'ROLE_NON_AUTORISE', status: 403 })
    await expect(enregistrerCorrectionIa(admin, acteurInspector, { ...correctionGott, correction: '' }))
      .rejects.toMatchObject({ code: 'VALIDATION_ECHOUEE', status: 422 })
  })

  test('déduplique par question (upsert) : une seule entrée mise à jour', async () => {
    const { admin, tables } = creerAdminMemoire()
    await enregistrerCorrectionIa(admin, acteurInspector, correctionGott)
    const maj = await enregistrerCorrectionIa(admin, acteurInspector, {
      ...correctionGott,
      correction: 'Pour GOTT, aucune homologation enregistrée (mise à jour).',
    })
    expect(tables.ia_corrections).toHaveLength(1)
    expect(maj.correction).toContain('mise à jour')
  })

  test('admin : rejeter retire la correction de la mémoire, valider la réactive', async () => {
    const { admin, tables } = creerAdminMemoire()
    const c = await enregistrerCorrectionIa(admin, acteurInspector, correctionGott)
    await basculerCorrectionIaAdmin(admin, acteurAdmin, { id: c.id, action: 'rejeter', motif: 'Test de rejet' })
    expect(tables.ia_corrections[0].statut).toBe('rejetee')
    let memoire = await chargerMemoireCorrections(admin, {
      question: correctionGott.question, module: 'agent-copilote', agentId: 'copilote',
    })
    expect(memoire.bloc).toBe('')

    await basculerCorrectionIaAdmin(admin, acteurAdmin, { id: c.id, action: 'valider' })
    expect(tables.ia_corrections[0].statut).toBe('validee')
    memoire = await chargerMemoireCorrections(admin, {
      question: correctionGott.question, module: 'agent-copilote', agentId: 'copilote',
    })
    expect(memoire.bloc).toContain('MÉMOIRE DE CORRECTIONS VALIDÉES')
    expect(memoire.bloc).toContain('aucune homologation')
    expect(memoire.ids).toEqual([c.id])

    const stats = await listerCorrectionsIaAdmin(admin)
    expect(stats).toMatchObject({ total: 1, validees: 1, rejetees: 0, en_attente: 0 })
  })

  test('sélection ciblée : ne mobilise que les corrections pertinentes pour la question', async () => {
    const { admin } = creerAdminMemoire()
    await enregistrerCorrectionIa(admin, acteurInspector, correctionGott)
    await enregistrerCorrectionIa(admin, acteurInspector, {
      question: 'Quelles formations sont planifiées ?',
      reponseIa: 'Aucune formation.',
      correction: 'Deux formations sont planifiées : SGS et GSI AGA.',
    })
    const memoire = await chargerMemoireCorrections(admin, {
      question: 'Où en est l’homologation de GOTT ?',
      module: 'agent-copilote',
      agentId: 'copilote',
      intention: 'homologation',
      aerodromeId: 'aero-gott',
    })
    expect(memoire.ids).toHaveLength(1)
    expect(memoire.bloc).toContain('homologation de GOTT')
    expect(memoire.bloc).not.toContain('formations sont planifiées')
  })

  test('formaterBlocCorrections reste borné et lisible', () => {
    const correction = {
      id: 'c1', module: 'agent-copilote', agent_id: 'copilote', intention: 'homologation',
      aerodrome_id: 'aero-gott', question: 'Question ?', reponse_ia: 'Mauvaise réponse',
      correction: 'Bonne réponse', contexte: {}, statut: 'validee', texte_hash: 'h',
      cree_par: null, role_createur: 'inspector', valide_par: null, valide_le: null,
      motif_rejet: null, created_at: '', updated_at: '',
    } as CorrectionIa
    const s = selectionnerCorrectionsPertinentes([correction], { question: 'Question ?' })
    expect(s).toHaveLength(1)
    const bloc = formaterBlocCorrections(s)
    expect(bloc).toContain('Réponse corrigée à privilégier')
    expect(bloc).toContain('Bonne réponse')
  })
})
