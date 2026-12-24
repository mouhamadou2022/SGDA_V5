'use client'

import React, { useEffect, useReducer, useState } from 'react'
import type { Editor } from '@tiptap/react'
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Brain, CaseLower, CaseUpper,
  ClipboardPaste, Clock, Copy, Download, FileSignature, FileText, Highlighter, Indent,
  Italic, Link2, List, ListOrdered, Loader2, Mic, MicOff, Outdent, Palette, Plus, Printer,
  Quote, Redo2, RefreshCw, RemoveFormatting, Replace, Save, Scissors, Search, Sparkles,
  Strikethrough, Subscript, Superscript, Table as TableIcon, Trash2, Underline, Undo2,
  Unlink, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import type { StatistiquesRedaction } from '@/lib/documents/socle/texteRiche'

const ZOOM_LEVELS = [50, 75, 100, 125, 150, 200]
const POLICES = ['Times New Roman', 'Arial', 'Calibri', 'Georgia', 'Garamond', 'Verdana', 'Courier New']
const TAILLES_POLICE = [8, 9, 10, 10.5, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36]
const INTERLIGNES = [
  { label: 'Interligne 1,0', value: '1' },
  { label: 'Interligne 1,15', value: '1.15' },
  { label: 'Interligne 1,5', value: '1.5' },
  { label: 'Interligne 2,0', value: '2' },
]
const ESPACEMENTS_PARAGRAPHE = [
  { label: 'Aucun', avant: 0, apres: 0 },
  { label: 'Compact', avant: 0, apres: 4 },
  { label: 'Normal', avant: 0, apres: 8 },
  { label: 'Aéré', avant: 0, apres: 12 },
]

function BoutonOutil({
  actif, onClick, titre, children, disabled = false, large = false,
}: {
  actif?: boolean
  onClick: () => void
  titre: string
  children: React.ReactNode
  disabled?: boolean
  large?: boolean
}) {
  return (
    <button
      type="button"
      title={titre}
      aria-label={titre}
      aria-pressed={actif === undefined ? undefined : actif}
      disabled={disabled}
      onMouseDown={(e) => { e.preventDefault(); if (!disabled) onClick() }}
      className={`inline-flex items-center justify-center rounded-md text-gray-700 transition-colors ${
        large ? 'h-7 gap-1.5 px-2.5 text-xs font-medium' : 'h-7 w-[26px]'
      } ${
        actif
          ? 'bg-brand-soft text-brand shadow-inner'
          : 'hover:bg-brand-soft hover:text-brand'
      } ${disabled ? 'cursor-not-allowed opacity-35' : 'cursor-pointer'}`}
    >
      {children}
    </button>
  )
}

function Groupe({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-0.5" role="group" aria-label={label}>
      {children}
    </div>
  )
}

function Separateur() {
  return <div className="mx-0.5 h-6 w-px shrink-0 bg-gray-200" aria-hidden="true" />
}

function Popover({
  ouvert, fermer, children, largeur = 'w-64',
}: {
  ouvert: boolean
  fermer: () => void
  children: React.ReactNode
  largeur?: string
}) {
  if (!ouvert) return null
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={fermer} aria-hidden="true" />
      <div className={`absolute left-0 top-full z-50 mt-1 rounded-lg border border-gray-200 bg-white p-3 shadow-xl ${largeur}`}>
        {children}
      </div>
    </>
  )
}

export interface RechercheRapport {
  recherche: string
  remplacement: string
  occurrences: number
  onRechercheChange: (valeur: string) => void
  onRemplacementChange: (valeur: string) => void
  onRemplacerPremier: () => void
  onToutRemplacer: () => void
}

export interface RapportBarreOutilsProps {
  editeur: Editor | null
  stats: StatistiquesRedaction
  lastSaved: Date | null
  readOnly: boolean
  isSigned: boolean
  onSave: () => void
  onExportPDF: () => void
  onExportWord: () => void
  onPrint: () => void
  onRegenerate: () => void
  onSigner: () => void
  onToggleChat: () => void
  chatOpen: boolean
  onDictate: () => void
  isDictating: boolean
  onShowVersions: () => void
  onAnalyse: () => void
  onAmeliorerSection: () => void
  isImproving: boolean
  sectionActiveTitre: string | null
  zoom: number
  onSetZoom: (zoom: number) => void
  recherche: RechercheRapport
}

export function RapportBarreOutils({
  editeur, stats, lastSaved, readOnly, isSigned,
  onSave, onExportPDF, onExportWord, onPrint, onRegenerate, onSigner,
  onToggleChat, chatOpen, onDictate, isDictating, onShowVersions,
  onAnalyse, onAmeliorerSection, isImproving, sectionActiveTitre,
  zoom, onSetZoom, recherche,
}: RapportBarreOutilsProps) {
  const [, rafraichir] = useReducer((n: number) => n + 1, 0)
  const [popoverTable, setPopoverTable] = useState(false)
  const [popoverLien, setPopoverLien] = useState(false)
  const [rechercheOuverte, setRechercheOuverte] = useState(false)
  const [lignesTable, setLignesTable] = useState('3')
  const [colonnesTable, setColonnesTable] = useState('3')
  const [enteteTable, setEnteteTable] = useState(true)
  const [urlLien, setUrlLien] = useState('')

  useEffect(() => {
    if (!editeur || editeur.isDestroyed) return
    const evenements = ['transaction', 'selectionUpdate', 'focus', 'update'] as const
    for (const evt of evenements) editeur.on(evt, rafraichir)
    rafraichir()
    return () => {
      for (const evt of evenements) editeur.off(evt, rafraichir)
    }
  }, [editeur])

  const actif = (
    nomOuAttributs: string | Record<string, unknown>,
    attributs?: Record<string, unknown>,
  ) => !!editeur && (typeof nomOuAttributs === 'string'
    ? editeur.isActive(nomOuAttributs, attributs)
    : editeur.isActive(nomOuAttributs))
  const pret = !!editeur && !editeur.isDestroyed && !readOnly && !isSigned
  const styleActuel = actif('heading', { level: 2 }) ? 'h2'
    : actif('heading', { level: 3 }) ? 'h3' : 'p'
  const couleurTexte = (editeur?.getAttributes('textStyle').color as string | undefined) || '#0d1726'
  const couleurSurlignage = (editeur?.getAttributes('highlight').color as string | undefined) || '#fde68a'
  const lienActif = actif('link')
  const dansTableau = actif('table')
  const policeActuelle = ((editeur?.getAttributes('textStyle').fontFamily as string | undefined) || '').replace(/['"]/g, '').split(',')[0]?.trim() || ''
  const tailleBrute = String(editeur?.getAttributes('textStyle').fontSize || '')
  const tailleActuelle = Number.parseFloat(tailleBrute) || ''
  const attributsParagraphe = editeur?.getAttributes('paragraph') || {}
  const interligneActuel = attributsParagraphe.interligne != null ? Number(attributsParagraphe.interligne) : 0
  const espaceAvantActuel = Number(attributsParagraphe.espaceAvant ?? 0)
  const espaceApresActuel = Number(attributsParagraphe.espaceApres ?? 8)
  const espacementIndex = ESPACEMENTS_PARAGRAPHE.findIndex(e => e.avant === espaceAvantActuel && e.apres === espaceApresActuel)
  const interligneConnu = !interligneActuel || INTERLIGNES.some(i => Number(i.value) === interligneActuel)
  const tailleConnue = tailleActuelle === '' || TAILLES_POLICE.includes(Number(tailleActuelle))

  const changerPolice = (valeur: string) => {
    if (!editeur) return
    if (!valeur) editeur.chain().focus().unsetFontFamily().run()
    else editeur.chain().focus().setFontFamily(valeur).run()
  }

  const changerTaille = (valeur: string) => {
    if (!editeur) return
    if (!valeur) editeur.chain().focus().unsetFontSize().run()
    else editeur.chain().focus().setFontSize(`${valeur}pt`).run()
  }

  const changerInterligne = (valeur: string) => {
    if (!editeur) return
    editeur.chain().focus().updateAttributes('paragraph', {
      interligne: valeur ? Number(valeur) : null,
    }).run()
  }

  const changerEspacement = (index: string) => {
    if (!editeur) return
    const choix = ESPACEMENTS_PARAGRAPHE[Number(index)] || ESPACEMENTS_PARAGRAPHE[2]
    editeur.chain().focus().updateAttributes('paragraph', {
      espaceAvant: choix.avant,
      espaceApres: choix.apres,
    }).run()
  }

  const selectionCourante = () => {
    if (!editeur) return null
    const { from, to, empty } = editeur.state.selection
    if (empty) return null
    return { from, to, texte: editeur.state.doc.textBetween(from, to, '\n') }
  }

  const copierSelection = async () => {
    const selection = selectionCourante()
    if (!selection || !selection.texte) return
    try { await navigator.clipboard.writeText(selection.texte) } catch { /* presse-papiers indisponible */ }
  }

  const couperSelection = async () => {
    const selection = selectionCourante()
    if (!selection || !editeur) return
    try { await navigator.clipboard.writeText(selection.texte) } catch { /* on coupe quand même */ }
    editeur.chain().focus().deleteRange({ from: selection.from, to: selection.to }).run()
  }

  const collerPressePapiers = async () => {
    if (!editeur) return
    try {
      const texte = await navigator.clipboard.readText()
      if (texte) editeur.chain().focus().insertContent(texte).run()
    } catch { /* autorisation presse-papiers refusée */ }
  }

  const changerCasse = (mode: 'upper' | 'lower') => {
    const selection = selectionCourante()
    if (!selection || !editeur) return
    const transforme = mode === 'upper'
      ? selection.texte.toLocaleUpperCase('fr-FR')
      : selection.texte.toLocaleLowerCase('fr-FR')
    if (transforme === selection.texte) return
    editeur.view.dispatch(editeur.state.tr.insertText(transforme, selection.from, selection.to))
    editeur.commands.focus()
  }

  const appliquerStyle = (valeur: string) => {
    if (!editeur) return
    if (valeur === 'p') editeur.chain().focus().setParagraph().run()
    else if (valeur === 'h2') editeur.chain().focus().setHeading({ level: 2 }).run()
    else if (valeur === 'h3') editeur.chain().focus().setHeading({ level: 3 }).run()
  }

  const ouvrirLien = () => {
    if (!editeur) return
    const href = String(editeur.getAttributes('link').href || '')
    setUrlLien(href)
    setPopoverLien(true)
  }

  const appliquerLien = () => {
    if (!editeur) return
    const url = urlLien.trim()
    if (!url) {
      editeur.chain().focus().extendMarkRange('link').unsetLink().run()
    } else if (/^(https?:\/\/|mailto:|\/)/i.test(url)) {
      editeur.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
    }
    setPopoverLien(false)
  }

  const insererTableau = () => {
    if (!editeur) return
    const rows = Math.max(1, Math.min(10, Number.parseInt(lignesTable, 10) || 3))
    const cols = Math.max(1, Math.min(8, Number.parseInt(colonnesTable, 10) || 3))
    editeur.chain().focus().insertTable({ rows, cols, withHeaderRow: enteteTable }).run()
    setPopoverTable(false)
  }

  const sauvegardeLabel = lastSaved
    ? `Enregistré à ${lastSaved.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
    : 'Modifications non enregistrées'

  return (
    <div className="sticky top-0 z-40 select-none border-b border-gray-200 bg-white shadow-sm">
      {/* Ligne 1 : actions document */}
      <div className="rapport-barre-actions flex flex-wrap items-center gap-1 border-b border-gray-100 px-2 py-1.5">
        <button type="button" onClick={onSave} disabled={readOnly || isSigned} className="btn btn-sm gap-1 px-2 py-1 text-[11px]">
          <Save className="h-3.5 w-3.5" /> Sauvegarder
        </button>

        <div className="flex-1" />

        {!readOnly && !isSigned && (
          <>
            <button
              type="button"
              onClick={onAmeliorerSection}
              disabled={!pret || !sectionActiveTitre || isImproving}
              title={sectionActiveTitre ? `Améliorer « ${sectionActiveTitre} » avec AERORISQ` : "Cliquez dans une section pour l'améliorer avec AERORISQ"}
              className="btn btn-sm gap-1 px-2 py-1 text-[11px]"
            >
              {isImproving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Améliorer
            </button>
            <button
              type="button"
              onClick={onToggleChat}
              className={`btn btn-sm gap-1 px-2 py-1 text-[11px] ${chatOpen ? 'btn-primary' : ''}`}
            >
              <Brain className="h-3.5 w-3.5" /> AERORISQ
            </button>
            <button
              type="button"
              onClick={onDictate}
              aria-label={isDictating ? 'Arrêter la dictée' : 'Dicter le texte'}
              title={isDictating ? 'Arrêter la dictée' : 'Dicter le texte dans la section active'}
              className={`btn btn-sm gap-1 px-2 py-1 text-[11px] ${isDictating ? 'bg-danger text-danger-foreground' : ''}`}
            >
              {isDictating ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            </button>
            <button type="button" onClick={onShowVersions} title="Historique des versions" aria-label="Historique des versions" className="btn btn-sm gap-1 px-2 py-1 text-[11px]">
              <Clock className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={onAnalyse} title="Analyse qualité du rapport" className="btn btn-sm gap-1 px-2 py-1 text-[11px]">
              Qualité
            </button>
            <button type="button" onClick={onRegenerate} title="Régénérer le rapport avec AERORISQ" className="btn btn-sm gap-1 px-2 py-1 text-[11px]">
              <RefreshCw className="h-3.5 w-3.5" /> Régénérer
            </button>
            <Separateur />
          </>
        )}

        <button type="button" onClick={onExportPDF} className="btn btn-sm gap-1 px-2 py-1 text-[11px]">
          <Download className="h-3.5 w-3.5" /> PDF
        </button>
        <button type="button" onClick={onExportWord} className="btn btn-sm gap-1 px-2 py-1 text-[11px]">
          <FileText className="h-3.5 w-3.5" /> Word
        </button>
        <button type="button" onClick={onPrint} className="btn btn-sm gap-1 px-2 py-1 text-[11px]">
          <Printer className="h-3.5 w-3.5" /> Imprimer
        </button>
        {!readOnly && !isSigned && (
          <button type="button" onClick={onSigner} className="btn btn-primary btn-sm gap-1 px-3 py-1 text-[11px]">
            <FileSignature className="h-3.5 w-3.5" /> Signer
          </button>
        )}
        {isSigned && <span className="px-2 text-[11px] font-medium text-success">Signé</span>}
      </div>

      {/* Ligne 2 : mise en forme riche */}
      <div
        className="flex flex-wrap items-center gap-0 px-2 py-1.5"
        role="toolbar"
        aria-label="Mise en forme du rapport"
      >
        <Groupe label="Presse-papiers">
          <BoutonOutil titre="Couper la sélection" disabled={!pret} onClick={() => { void couperSelection() }}>
            <Scissors className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Copier la sélection" disabled={!pret} onClick={() => { void copierSelection() }}>
            <Copy className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Coller" disabled={!pret} onClick={() => { void collerPressePapiers() }}>
            <ClipboardPaste className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Annuler (Ctrl+Z)" onClick={() => editeur?.chain().focus().undo().run()} disabled={!pret}>
            <Undo2 className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Rétablir (Ctrl+Y)" onClick={() => editeur?.chain().focus().redo().run()} disabled={!pret}>
            <Redo2 className="h-3.5 w-3.5" />
          </BoutonOutil>
        </Groupe>

        <Separateur />

        <select
          aria-label="Police"
          value={POLICES.includes(policeActuelle) ? policeActuelle : ''}
          onChange={(e) => changerPolice(e.target.value)}
          disabled={!pret}
          title="Police"
          className="h-7 w-[118px] cursor-pointer rounded-md border border-gray-200 bg-white px-2 text-[11px] disabled:opacity-40"
        >
          <option value="">Police (défaut)</option>
          {POLICES.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
        <select
          aria-label="Taille du texte"
          value={tailleActuelle === '' ? '' : String(tailleActuelle)}
          onChange={(e) => changerTaille(e.target.value)}
          disabled={!pret}
          title="Taille du texte"
          className="h-7 w-[62px] cursor-pointer rounded-md border border-gray-200 bg-white px-1 text-[11px] disabled:opacity-40"
        >
          <option value="">Auto</option>
          {!tailleConnue && <option value={String(tailleActuelle)}>{tailleActuelle} pt</option>}
          {TAILLES_POLICE.map(t => <option key={t} value={t}>{t} pt</option>)}
        </select>
        <select
          aria-label="Style de paragraphe"
          value={styleActuel}
          onChange={(e) => appliquerStyle(e.target.value)}
          disabled={!pret}
          title="Style de paragraphe"
          className="h-7 cursor-pointer rounded-md border border-gray-200 bg-white px-2 text-[11px] disabled:opacity-40"
        >
          <option value="p">Normal</option>
          <option value="h2">Titre de section</option>
          <option value="h3">Sous-titre</option>
        </select>

        <Separateur />

        <select
          aria-label="Interligne"
          value={interligneActuel ? String(interligneActuel) : ''}
          onChange={(e) => changerInterligne(e.target.value)}
          disabled={!pret}
          title="Interligne"
          className="h-7 cursor-pointer rounded-md border border-gray-200 bg-white px-1 text-[11px] disabled:opacity-40"
        >
          <option value="">Interligne</option>
          {!interligneConnu && <option value={String(interligneActuel)}>Interligne {interligneActuel}</option>}
          {INTERLIGNES.map(i => <option key={i.value} value={i.value}>{i.label}</option>)}
        </select>
        <select
          aria-label="Espacement du paragraphe"
          value={String(espacementIndex)}
          onChange={(e) => changerEspacement(e.target.value)}
          disabled={!pret}
          title="Espacement du paragraphe"
          className="h-7 cursor-pointer rounded-md border border-gray-200 bg-white px-1 text-[11px] disabled:opacity-40"
        >
          {espacementIndex === -1 && <option value="-1">Personnalisé</option>}
          {ESPACEMENTS_PARAGRAPHE.map((espacement, index) => (
            <option key={espacement.label} value={String(index)}>{espacement.label}</option>
          ))}
        </select>

        <Separateur />

        <Groupe label="Mise en forme du texte">
          <BoutonOutil titre="Gras (Ctrl+B)" actif={actif('bold')} disabled={!pret}
            onClick={() => editeur?.chain().focus().toggleBold().run()}>
            <Bold className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Italique (Ctrl+I)" actif={actif('italic')} disabled={!pret}
            onClick={() => editeur?.chain().focus().toggleItalic().run()}>
            <Italic className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Souligné (Ctrl+U)" actif={actif('underline')} disabled={!pret}
            onClick={() => editeur?.chain().focus().toggleUnderline().run()}>
            <Underline className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Barré" actif={actif('strike')} disabled={!pret}
            onClick={() => editeur?.chain().focus().toggleStrike().run()}>
            <Strikethrough className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Indice" actif={actif('indice')} disabled={!pret}
            onClick={() => editeur?.chain().focus().toggleMark('indice').run()}>
            <Subscript className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Exposant" actif={actif('exposant')} disabled={!pret}
            onClick={() => editeur?.chain().focus().toggleMark('exposant').run()}>
            <Superscript className="h-3.5 w-3.5" />
          </BoutonOutil>
        </Groupe>

        <Separateur />

        <Groupe label="Casse">
          <BoutonOutil titre="MAJUSCULES" disabled={!pret} onClick={() => changerCasse('upper')}>
            <CaseUpper className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="minuscules" disabled={!pret} onClick={() => changerCasse('lower')}>
            <CaseLower className="h-3.5 w-3.5" />
          </BoutonOutil>
        </Groupe>

        <Separateur />

        <Groupe label="Couleurs">
          <label className="relative inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md hover:bg-brand-soft" title="Couleur du texte">
            <Palette className="h-3.5 w-3.5 text-gray-700" />
            <span className="pointer-events-none absolute bottom-0.5 left-1/2 h-[3px] w-3.5 -translate-x-1/2 rounded-sm" style={{ backgroundColor: couleurTexte }} />
            <input
              type="color"
              aria-label="Couleur du texte"
              value={couleurTexte.startsWith('#') ? couleurTexte : '#0d1726'}
              disabled={!pret}
              onChange={(e) => editeur?.chain().focus().setColor(e.target.value).run()}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            />
          </label>
          <BoutonOutil titre="Réinitialiser la couleur du texte" disabled={!pret || !actif('textStyle', { color: couleurTexte })}
            onClick={() => editeur?.chain().focus().unsetColor().run()}>
            <X className="h-3 w-3" />
          </BoutonOutil>
          <label className="relative inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md hover:bg-brand-soft" title="Surlignage">
            <Highlighter className="h-3.5 w-3.5 text-gray-700" />
            <span className="pointer-events-none absolute bottom-0.5 left-1/2 h-[3px] w-3.5 -translate-x-1/2 rounded-sm" style={{ backgroundColor: couleurSurlignage }} />
            <input
              type="color"
              aria-label="Couleur de surlignage"
              value={couleurSurlignage.startsWith('#') ? couleurSurlignage : '#fde68a'}
              disabled={!pret}
              onChange={(e) => editeur?.chain().focus().toggleHighlight({ color: e.target.value }).run()}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            />
          </label>
          <BoutonOutil titre="Supprimer le surlignage" disabled={!pret || !actif('highlight')}
            onClick={() => editeur?.chain().focus().unsetHighlight().run()}>
            <X className="h-3 w-3" />
          </BoutonOutil>
        </Groupe>

        <Separateur />

        <Groupe label="Alignement">
          <BoutonOutil titre="Aligner à gauche" actif={actif({ textAlign: 'left' })} disabled={!pret}
            onClick={() => editeur?.chain().focus().setTextAlign('left').run()}>
            <AlignLeft className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Centrer" actif={actif({ textAlign: 'center' })} disabled={!pret}
            onClick={() => editeur?.chain().focus().setTextAlign('center').run()}>
            <AlignCenter className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Aligner à droite" actif={actif({ textAlign: 'right' })} disabled={!pret}
            onClick={() => editeur?.chain().focus().setTextAlign('right').run()}>
            <AlignRight className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Justifier" actif={actif({ textAlign: 'justify' })} disabled={!pret}
            onClick={() => editeur?.chain().focus().setTextAlign('justify').run()}>
            <AlignJustify className="h-3.5 w-3.5" />
          </BoutonOutil>
        </Groupe>

        <Separateur />

        <Groupe label="Listes">
          <BoutonOutil titre="Liste à puces" actif={actif('bulletList')} disabled={!pret}
            onClick={() => editeur?.chain().focus().toggleBulletList().run()}>
            <List className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Liste numérotée" actif={actif('orderedList')} disabled={!pret}
            onClick={() => editeur?.chain().focus().toggleOrderedList().run()}>
            <ListOrdered className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Augmenter le retrait" disabled={!pret || !(actif('bulletList') || actif('orderedList'))}
            onClick={() => editeur?.chain().focus().sinkListItem('listItem').run()}>
            <Indent className="h-3.5 w-3.5" />
          </BoutonOutil>
          <BoutonOutil titre="Diminuer le retrait" disabled={!pret || !(actif('bulletList') || actif('orderedList'))}
            onClick={() => editeur?.chain().focus().liftListItem('listItem').run()}>
            <Outdent className="h-3.5 w-3.5" />
          </BoutonOutil>
        </Groupe>

        <Separateur />

        <BoutonOutil titre="Encadré / citation" actif={actif('blockquote')} disabled={!pret}
          onClick={() => editeur?.chain().focus().toggleBlockquote().run()}>
          <Quote className="h-3.5 w-3.5" />
        </BoutonOutil>

        <div className="relative">
          <BoutonOutil titre="Insérer un lien" actif={lienActif} disabled={!pret} onClick={ouvrirLien}>
            <Link2 className="h-3.5 w-3.5" />
          </BoutonOutil>
          <Popover ouvert={popoverLien} fermer={() => setPopoverLien(false)}>
            <label className="mb-1 block text-xs font-medium text-foreground" htmlFor="rapport-lien-url">Adresse du lien</label>
            <input
              id="rapport-lien-url"
              type="url"
              value={urlLien}
              onChange={(e) => setUrlLien(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); appliquerLien() } }}
              placeholder="https://…"
              className="form-input w-full text-xs"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              {lienActif && (
                <button
                  type="button"
                  onClick={() => { editeur?.chain().focus().extendMarkRange('link').unsetLink().run(); setPopoverLien(false) }}
                  className="btn btn-sm gap-1 text-[11px] text-danger"
                >
                  <Unlink className="h-3 w-3" /> Retirer
                </button>
              )}
              <button type="button" onClick={appliquerLien} className="btn btn-primary btn-sm ml-auto text-[11px]">Appliquer</button>
            </div>
          </Popover>
        </div>

        <div className="relative">
          <BoutonOutil titre="Insérer un tableau" actif={dansTableau} disabled={!pret} onClick={() => setPopoverTable(v => !v)}>
            <TableIcon className="h-3.5 w-3.5" />
          </BoutonOutil>
          <Popover ouvert={popoverTable} fermer={() => setPopoverTable(false)} largeur="w-60">
            <p className="mb-2 text-xs font-semibold text-foreground">Insérer un tableau</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] text-muted-foreground">
                Lignes
                <input aria-label="Nombre de lignes" type="number" min={1} max={10} value={lignesTable}
                  onChange={(e) => setLignesTable(e.target.value)} className="form-input mt-1 h-7 w-full text-xs" />
              </label>
              <label className="text-[11px] text-muted-foreground">
                Colonnes
                <input aria-label="Nombre de colonnes" type="number" min={1} max={8} value={colonnesTable}
                  onChange={(e) => setColonnesTable(e.target.value)} className="form-input mt-1 h-7 w-full text-xs" />
              </label>
            </div>
            <label className="mt-2 flex items-center gap-2 text-[11px] text-foreground">
              <input type="checkbox" checked={enteteTable} onChange={(e) => setEnteteTable(e.target.checked)} />
              Ligne d’en-tête
            </label>
            <button type="button" onClick={insererTableau} className="btn btn-primary btn-sm mt-3 w-full gap-1 text-[11px]">
              <Plus className="h-3 w-3" /> Insérer
            </button>
          </Popover>
        </div>

        {dansTableau && (
          <Groupe label="Tableau actif">
            <BoutonOutil large titre="Ajouter une ligne" disabled={!pret} onClick={() => editeur?.chain().focus().addRowAfter().run()}>
              <Plus className="h-3 w-3" /> <span className="text-[10px] font-semibold">Ligne</span>
            </BoutonOutil>
            <BoutonOutil large titre="Ajouter une colonne" disabled={!pret} onClick={() => editeur?.chain().focus().addColumnAfter().run()}>
              <Plus className="h-3 w-3" /> <span className="text-[10px] font-semibold">Colonne</span>
            </BoutonOutil>
            <BoutonOutil large titre="Supprimer la ligne" disabled={!pret} onClick={() => editeur?.chain().focus().deleteRow().run()}>
              <Trash2 className="h-3 w-3" /> <span className="text-[10px] font-semibold">Ligne</span>
            </BoutonOutil>
            <BoutonOutil large titre="Supprimer la colonne" disabled={!pret} onClick={() => editeur?.chain().focus().deleteColumn().run()}>
              <Trash2 className="h-3 w-3" /> <span className="text-[10px] font-semibold">Colonne</span>
            </BoutonOutil>
            <BoutonOutil large titre="Supprimer le tableau" disabled={!pret} onClick={() => editeur?.chain().focus().deleteTable().run()}>
              <Trash2 className="h-3.5 w-3.5 text-danger" /> <span className="text-[10px] font-semibold">Tableau</span>
            </BoutonOutil>
          </Groupe>
        )}

        <Separateur />

        <BoutonOutil titre="Effacer la mise en forme" disabled={!pret}
          onClick={() => editeur?.chain().focus().unsetAllMarks().run()}>
          <RemoveFormatting className="h-3.5 w-3.5" />
        </BoutonOutil>

        <div className="flex-1" />

        <BoutonOutil
          titre="Rechercher et remplacer dans le rapport"
          actif={rechercheOuverte}
          onClick={() => setRechercheOuverte(v => !v)}
        >
          <Search className="h-3.5 w-3.5" />
        </BoutonOutil>
      </div>

      {rechercheOuverte && (
        <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 bg-gray-50 px-3 py-1.5">
          <input
            aria-label="Rechercher dans le rapport"
            type="text"
            value={recherche.recherche}
            onChange={(e) => recherche.onRechercheChange(e.target.value)}
            placeholder="Rechercher…"
            className="form-input h-7 text-xs"
            style={{ width: '12rem' }}
            autoFocus
          />
          <input
            aria-label="Remplacer par"
            type="text"
            value={recherche.remplacement}
            onChange={(e) => recherche.onRemplacementChange(e.target.value)}
            placeholder="Remplacer par…"
            className="form-input h-7 text-xs"
            style={{ width: '12rem' }}
          />
          <button
            type="button"
            onClick={recherche.onRemplacerPremier}
            disabled={!recherche.recherche.trim() || recherche.occurrences === 0}
            className="btn btn-sm gap-1 px-2 py-1 text-[11px]"
          >
            <Replace className="h-3.5 w-3.5" /> Remplacer
          </button>
          <button
            type="button"
            onClick={recherche.onToutRemplacer}
            disabled={!recherche.recherche.trim() || recherche.occurrences === 0}
            className="btn btn-sm gap-1 px-2 py-1 text-[11px]"
          >
            <Replace className="h-3.5 w-3.5" /> Tout remplacer{recherche.recherche.trim() ? ` (${recherche.occurrences})` : ''}
          </button>
          <span className="text-[11px] text-muted-foreground">
            {recherche.recherche.trim()
              ? `${recherche.occurrences} occurrence${recherche.occurrences > 1 ? 's' : ''} dans le rapport`
              : 'Saisissez un texte à rechercher'}
          </span>
          <button type="button" onClick={() => setRechercheOuverte(false)} aria-label="Fermer la recherche" className="ml-auto text-gray-400 hover:text-gray-600">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Ligne 3 : statistiques, sauvegarde et zoom */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-100 bg-gray-50/70 px-2 py-1 text-[11px] text-gray-500">
        <span className="min-w-0 flex-1 truncate">
          {!editeur && !readOnly && !isSigned
            ? 'Cliquez dans une section pour la modifier avec la barre d’outils.'
            : (sectionActiveTitre ? `Section active : ${sectionActiveTitre}` : 'Document du rapport')}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground" role="status" aria-live="polite">
          <Clock className="h-3 w-3" /> {sauvegardeLabel}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span><strong className="text-gray-700">{stats.mots}</strong> mots</span>
          <span>· <strong className="text-gray-700">{stats.caracteres}</strong> car.</span>
          <span>· <strong className="text-gray-700">{stats.paragraphes}</strong> §</span>
          <span>· ~{stats.tempsLectureMin} min</span>
        </span>
        <div className="flex shrink-0 items-center gap-0.5" role="group" aria-label="Zoom du document">
          <BoutonOutil titre="Zoom arrière" onClick={() => onSetZoom(Math.max(50, zoom - 25))}>
            <ZoomOut className="h-3.5 w-3.5" />
          </BoutonOutil>
          <select
            aria-label="Niveau de zoom"
            value={zoom}
            onChange={(e) => onSetZoom(Number(e.target.value))}
            className="h-6 cursor-pointer rounded-md border border-gray-200 bg-white px-1 text-[11px]"
          >
            {ZOOM_LEVELS.map(z => <option key={z} value={z}>{z} %</option>)}
          </select>
          <BoutonOutil titre="Zoom avant" onClick={() => onSetZoom(Math.min(200, zoom + 25))}>
            <ZoomIn className="h-3.5 w-3.5" />
          </BoutonOutil>
        </div>
      </div>
    </div>
  )
}
