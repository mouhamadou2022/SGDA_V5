'use client'


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useEffect, useReducer, useState } from 'react'
import type { Editor } from '@tiptap/react'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CaseLower,
  CaseUpper,
  ClipboardPaste,
  Clock,
  Copy,
  Download,
  FilePen,
  FileSignature,
  FileText,
  Highlighter,
  Indent,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Mic,
  MicOff,
  Outdent,
  Palette,
  Plus,
  Printer,
  Quote,
  Redo2,
  RefreshCw,
  RemoveFormatting,
  Replace,
  Save,
  Scissors,
  Search,
  Sparkles,
  Strikethrough,
  Subscript,
  Superscript,
  Table as TableIcon,
  Trash2,
  Underline,
  Undo2,
  Unlink,
  X,
  ZoomIn,
  ZoomOut,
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

type OngletRapport = 'accueil' | 'insertion' | 'miseEnPage' | 'paragraphe' | 'styles' | 'revision' | 'affichage' | 'copilote'

const ONGLETS: Array<{ cle: OngletRapport; label: string }> = [
  { cle: 'accueil', label: 'Accueil' },
  { cle: 'insertion', label: 'Insertion' },
  { cle: 'miseEnPage', label: 'Mise en page' },
  { cle: 'paragraphe', label: 'Paragraphe' },
  { cle: 'styles', label: 'Styles' },
  { cle: 'revision', label: 'Révision' },
  { cle: 'affichage', label: 'Affichage' },
  { cle: 'copilote', label: 'Copilote AERORISQ' },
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
    <div className="flex flex-col items-center gap-0.5 px-1" role="group" aria-label={label}>
      <div className="flex items-center gap-0">{children}</div>
      <span className="text-[9px] uppercase tracking-wide text-gray-400 leading-none select-none">{label}</span>
    </div>
  )
}

function Separateur() {
  return <div className="mx-1 h-8 w-px shrink-0 bg-gray-200" aria-hidden="true" />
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
  onOuvrirOnlyOffice: () => void
  onlyOfficeEnCours?: boolean
  onlyOfficeDisponible?: boolean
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
  onAjouterSection: () => void
}

export function RapportBarreOutils({
  editeur, stats, lastSaved, readOnly, isSigned,
  onSave, onExportPDF, onExportWord, onOuvrirOnlyOffice, onlyOfficeEnCours = false,
  onlyOfficeDisponible = false,
  onPrint, onRegenerate, onSigner,
  onToggleChat, chatOpen, onDictate, isDictating, onShowVersions,
  onAnalyse, onAmeliorerSection, isImproving, sectionActiveTitre,
  zoom, onSetZoom, recherche, onAjouterSection,
}: RapportBarreOutilsProps) {
  const [, rafraichir] = useReducer((n: number) => n + 1, 0)
  const [onglet, setOnglet] = useState<OngletRapport>('accueil')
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
  const dansListe = actif('bulletList') || actif('orderedList')

  const appliquerStyle = (valeur: string) => {
    if (!editeur) return
    if (valeur === 'p') editeur.chain().focus().setParagraph().run()
    else if (valeur === 'h2') editeur.chain().focus().setHeading({ level: 2 }).run()
    else if (valeur === 'h3') editeur.chain().focus().setHeading({ level: 3 }).run()
  }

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

  const sauvegardeLabel = lastSaved
    ? `Enregistré à ${lastSaved.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
    : 'Non enregistré'

  const groupePressePapiers = (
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
      <BoutonOutil titre="Annuler (Ctrl+Z)" disabled={!pret} onClick={() => editeur?.chain().focus().undo().run()}>
        <Undo2 className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="Rétablir (Ctrl+Y)" disabled={!pret} onClick={() => editeur?.chain().focus().redo().run()}>
        <Redo2 className="h-3.5 w-3.5" />
      </BoutonOutil>
    </Groupe>
  )

  const groupePolice = (
    <Groupe label="Police">
      <select
        aria-label="Police"
        value={POLICES.includes(policeActuelle) ? policeActuelle : ''}
        onChange={(e) => changerPolice(e.target.value)}
        disabled={!pret}
        title="Police"
        className="mr-1 h-7 w-[110px] cursor-pointer rounded-md border border-gray-200 bg-white px-1.5 text-[11px] disabled:opacity-40"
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
        className="mr-1 h-7 w-[58px] cursor-pointer rounded-md border border-gray-200 bg-white px-1 text-[11px] disabled:opacity-40"
      >
        <option value="">Auto</option>
        {!tailleConnue && <option value={String(tailleActuelle)}>{tailleActuelle}</option>}
        {TAILLES_POLICE.map(t => <option key={t} value={t}>{t}</option>)}
      </select>
      <BoutonOutil titre="Gras (Ctrl+B)" actif={actif('bold')} disabled={!pret} onClick={() => editeur?.chain().focus().toggleBold().run()}>
        <Bold className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="Italique (Ctrl+I)" actif={actif('italic')} disabled={!pret} onClick={() => editeur?.chain().focus().toggleItalic().run()}>
        <Italic className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="Souligné (Ctrl+U)" actif={actif('underline')} disabled={!pret} onClick={() => editeur?.chain().focus().toggleUnderline().run()}>
        <Underline className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="Barré" actif={actif('strike')} disabled={!pret} onClick={() => editeur?.chain().focus().toggleStrike().run()}>
        <Strikethrough className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="Indice" actif={actif('indice')} disabled={!pret} onClick={() => editeur?.chain().focus().toggleMark('indice').run()}>
        <Subscript className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="Exposant" actif={actif('exposant')} disabled={!pret} onClick={() => editeur?.chain().focus().toggleMark('exposant').run()}>
        <Superscript className="h-3.5 w-3.5" />
      </BoutonOutil>
      <label className="relative ml-1 inline-flex h-7 w-[26px] cursor-pointer items-center justify-center rounded-md hover:bg-brand-soft" title="Couleur du texte">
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
      <label className="relative inline-flex h-7 w-[26px] cursor-pointer items-center justify-center rounded-md hover:bg-brand-soft" title="Surlignage">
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
      <BoutonOutil titre="Supprimer le surlignage" disabled={!pret || !actif('highlight')} onClick={() => editeur?.chain().focus().unsetHighlight().run()}>
        <X className="h-3 w-3" />
      </BoutonOutil>
      <BoutonOutil titre="MAJUSCULES" disabled={!pret} onClick={() => changerCasse('upper')}>
        <CaseUpper className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="minuscules" disabled={!pret} onClick={() => changerCasse('lower')}>
        <CaseLower className="h-3.5 w-3.5" />
      </BoutonOutil>
    </Groupe>
  )

  const groupeAlignement = (
    <Groupe label="Alignement">
      <BoutonOutil titre="Aligner à gauche" actif={actif({ textAlign: 'left' })} disabled={!pret} onClick={() => editeur?.chain().focus().setTextAlign('left').run()}>
        <AlignLeft className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="Centrer" actif={actif({ textAlign: 'center' })} disabled={!pret} onClick={() => editeur?.chain().focus().setTextAlign('center').run()}>
        <AlignCenter className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="Aligner à droite" actif={actif({ textAlign: 'right' })} disabled={!pret} onClick={() => editeur?.chain().focus().setTextAlign('right').run()}>
        <AlignRight className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="Justifier" actif={actif({ textAlign: 'justify' })} disabled={!pret} onClick={() => editeur?.chain().focus().setTextAlign('justify').run()}>
        <AlignJustify className="h-3.5 w-3.5" />
      </BoutonOutil>
    </Groupe>
  )

  const groupeListes = (
    <Groupe label="Listes">
      <BoutonOutil titre="Liste à puces" actif={actif('bulletList')} disabled={!pret} onClick={() => editeur?.chain().focus().toggleBulletList().run()}>
        <List className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="Liste numérotée" actif={actif('orderedList')} disabled={!pret} onClick={() => editeur?.chain().focus().toggleOrderedList().run()}>
        <ListOrdered className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="Augmenter le retrait" disabled={!pret || !dansListe} onClick={() => editeur?.chain().focus().sinkListItem('listItem').run()}>
        <Indent className="h-3.5 w-3.5" />
      </BoutonOutil>
      <BoutonOutil titre="Diminuer le retrait" disabled={!pret || !dansListe} onClick={() => editeur?.chain().focus().liftListItem('listItem').run()}>
        <Outdent className="h-3.5 w-3.5" />
      </BoutonOutil>
    </Groupe>
  )

  const groupeEncadre = (
    <Groupe label="Encadré">
      <BoutonOutil titre="Encadré / citation" actif={actif('blockquote')} disabled={!pret} onClick={() => editeur?.chain().focus().toggleBlockquote().run()}>
        <Quote className="h-3.5 w-3.5" />
      </BoutonOutil>
    </Groupe>
  )

  const groupeCouleurs = (
    <Groupe label="Couleurs">
      <label className="relative inline-flex h-7 w-[26px] cursor-pointer items-center justify-center rounded-md hover:bg-brand-soft" title="Couleur du texte">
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
      <label className="relative inline-flex h-7 w-[26px] cursor-pointer items-center justify-center rounded-md hover:bg-brand-soft" title="Surlignage">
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
    </Groupe>
  )

  const selecteurInterligne = (
    <select
      aria-label="Interligne"
      value={interligneActuel ? String(interligneActuel) : ''}
      onChange={(e) => changerInterligne(e.target.value)}
      disabled={!pret}
      title="Interligne"
      className="h-7 w-[116px] cursor-pointer rounded-md border border-gray-200 bg-white px-1 text-[11px] disabled:opacity-40"
    >
      <option value="">Interligne</option>
      {!interligneConnu && <option value={String(interligneActuel)}>Interligne {interligneActuel}</option>}
      {INTERLIGNES.map(i => <option key={i.value} value={i.value}>{i.label}</option>)}
    </select>
  )

  const selecteurEspacement = (
    <select
      aria-label="Espacement du paragraphe"
      value={String(espacementIndex)}
      onChange={(e) => changerEspacement(e.target.value)}
      disabled={!pret}
      title="Espacement du paragraphe"
      className="h-7 w-[96px] cursor-pointer rounded-md border border-gray-200 bg-white px-1 text-[11px] disabled:opacity-40"
    >
      {espacementIndex === -1 && <option value="-1">Personnalisé</option>}
      {ESPACEMENTS_PARAGRAPHE.map((espacement, index) => (
        <option key={espacement.label} value={String(index)}>{espacement.label}</option>
      ))}
    </select>
  )

  const boutonRecherche = (
    <BoutonOutil titre="Rechercher et remplacer dans le rapport" actif={rechercheOuverte} onClick={() => setRechercheOuverte(v => !v)}>
      <Search className="h-3.5 w-3.5" />
    </BoutonOutil>
  )

  const tableauPopover = (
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
  )

  const boutonsTableau = dansTableau ? (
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
  ) : null

  const boutonLien = (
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
  )

  const boutonEffacer = (
    <BoutonOutil titre="Effacer la mise en forme" disabled={!pret} onClick={() => editeur?.chain().focus().unsetAllMarks().run()}>
      <RemoveFormatting className="h-3.5 w-3.5" />
    </BoutonOutil>
  )

  return (
    <div className="sticky top-0 z-40 select-none border-b border-gray-200 bg-white shadow-sm">
      {/* Onglets façon Word + actions rapides */}
      <div className="rapport-barre-actions flex flex-wrap items-center gap-1 border-b border-gray-100 px-2 pt-1">
        <div className="flex items-center" role="tablist" aria-label="Onglets de l’éditeur">
          {ONGLETS.map(t => (
            <button
              key={t.cle}
              type="button"
              role="tab"
              aria-selected={onglet === t.cle}
              onClick={() => setOnglet(t.cle)}
              className={`border-b-2 px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                onglet === t.cle
                  ? 'border-brand bg-brand-soft/40 text-brand'
                  : 'border-transparent text-gray-500 hover:bg-gray-50 hover:text-gray-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1" />

        <button type="button" onClick={onSave} disabled={readOnly || isSigned} className="btn btn-sm gap-1 px-2 py-1 text-[11px]">
          <Save className="h-3.5 w-3.5" /> Sauvegarder
        </button>
        <button type="button" onClick={onExportPDF} className="btn btn-sm gap-1 px-2 py-1 text-[11px]">
          <Download className="h-3.5 w-3.5" /> PDF
        </button>
        <button type="button" onClick={onExportWord} className="btn btn-sm gap-1 px-2 py-1 text-[11px]">
          <FileText className="h-3.5 w-3.5" /> Word
        </button>
        {onlyOfficeDisponible && (
          <button
            type="button"
            onClick={onOuvrirOnlyOffice}
            disabled={readOnly || isSigned || onlyOfficeEnCours}
            title="Édition Word avancée avec ONLYOFFICE (suivi des modifications, commentaires, mise en forme complète)"
            className="btn btn-sm gap-1 px-2 py-1 text-[11px]"
          >
            {onlyOfficeEnCours
              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
              : <FilePen className="h-3.5 w-3.5" />}
            Éditeur Word
          </button>
        )}
        <button type="button" onClick={onPrint} className="btn btn-sm gap-1 px-2 py-1 text-[11px]">
          <Printer className="h-3.5 w-3.5" /> Imprimer
        </button>
        {!readOnly && !isSigned && (
          <button type="button" onClick={onSigner} className="btn btn-primary btn-sm gap-1 px-2.5 py-1 text-[11px]">
            <FileSignature className="h-3.5 w-3.5" /> Signer
          </button>
        )}
        {isSigned && <span className="px-2 text-[11px] font-medium text-success">Signé</span>}
      </div>

      {/* Ruban de l'onglet actif */}
      <div
        className="flex min-h-[46px] flex-wrap items-center gap-0 px-2 py-1.5"
        role="toolbar"
        aria-label={`Ruban ${ONGLETS.find(o => o.cle === onglet)?.label}`}
      >
        {onglet === 'accueil' && (
          <>
            {groupePressePapiers}
            <Separateur />
            {groupePolice}
            <Separateur />
            {groupeAlignement}
            {groupeListes}
            <Separateur />
            <Groupe label="Styles">
              <select
                aria-label="Style de paragraphe"
                value={styleActuel}
                onChange={(e) => appliquerStyle(e.target.value)}
                disabled={!pret}
                title="Style de paragraphe"
                className="h-7 w-[122px] cursor-pointer rounded-md border border-gray-200 bg-white px-1.5 text-[11px] disabled:opacity-40"
              >
                <option value="p">Normal</option>
                <option value="h2">Titre de section</option>
                <option value="h3">Sous-titre</option>
              </select>
            </Groupe>
            <Separateur />
            {groupeEncadre}
            {boutonEffacer}
            <div className="flex-1" />
            {boutonRecherche}
          </>
        )}

        {onglet === 'insertion' && (
          <>
            <Groupe label="Tableau">
              {tableauPopover}
            </Groupe>
            {boutonsTableau}
            <Separateur />
            <Groupe label="Lien">{boutonLien}</Groupe>
            {groupeEncadre}
            <Separateur />
            <Groupe label="Section">
              <BoutonOutil large titre="Ajouter une section rédigée" disabled={!pret} onClick={onAjouterSection}>
                <Plus className="h-3.5 w-3.5" /> Nouvelle section
              </BoutonOutil>
            </Groupe>
            <Separateur />
            <div className="flex-1" />
            {boutonRecherche}
          </>
        )}

        {onglet === 'miseEnPage' && (
          <>
            <Groupe label="Interligne et espacement">
              {selecteurInterligne}
              {selecteurEspacement}
            </Groupe>
            <Separateur />
            {groupeAlignement}
            {groupeListes}
            <Separateur />
            <div className="flex-1" />
          </>
        )}

        {onglet === 'affichage' && (
          <>
            <Groupe label="Zoom">
              <BoutonOutil titre="Zoom arrière" onClick={() => onSetZoom(Math.max(50, zoom - 25))}>
                <ZoomOut className="h-3.5 w-3.5" />
              </BoutonOutil>
              <select
                aria-label="Niveau de zoom"
                value={zoom}
                onChange={(e) => onSetZoom(Number(e.target.value))}
                className="mr-1 h-7 cursor-pointer rounded-md border border-gray-200 bg-white px-1 text-[11px]"
              >
                {ZOOM_LEVELS.map(z => <option key={z} value={z}>{z} %</option>)}
              </select>
              <BoutonOutil titre="Zoom avant" onClick={() => onSetZoom(Math.min(200, zoom + 25))}>
                <ZoomIn className="h-3.5 w-3.5" />
              </BoutonOutil>
              <BoutonOutil large titre="Réinitialiser le zoom à 100 %" onClick={() => onSetZoom(100)}>
                <span className="text-[10px] font-semibold">100 %</span>
              </BoutonOutil>
            </Groupe>
            <Separateur />
            <Groupe label="Navigation">
              <BoutonOutil
                large
                titre="Aller au sommaire"
                onClick={() => document.querySelector<HTMLElement>('.sommaire-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              >
                <List className="h-3.5 w-3.5" /> Sommaire
              </BoutonOutil>
              <BoutonOutil
                large
                titre="Aller aux annexes"
                onClick={() => {
                  const sections = document.querySelectorAll<HTMLElement>('.rapport-content .rapport-section')
                  sections[sections.length - 1]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }}
              >
                <FileText className="h-3.5 w-3.5" /> Annexes
              </BoutonOutil>
            </Groupe>
            <Separateur />
            <Groupe label="Fenêtre">
              <BoutonOutil
                large
                titre="Basculer en plein écran"
                onClick={() => {
                  if (document.fullscreenElement) void document.exitFullscreen()
                  else void document.documentElement.requestFullscreen?.()
                }}
              >
                <ZoomIn className="h-3.5 w-3.5" /> Plein écran
              </BoutonOutil>
            </Groupe>
          </>
        )}

        {onglet === 'paragraphe' && (
          <>
            {groupeAlignement}
            {groupeListes}
            <Separateur />
            <Groupe label="Interligne et espacement">
              {selecteurInterligne}
              {selecteurEspacement}
            </Groupe>
            <Separateur />
            {groupeEncadre}
            {boutonEffacer}
          </>
        )}

        {onglet === 'styles' && (
          <>
            <Groupe label="Styles de paragraphe">
              {[
                { valeur: 'p', label: 'Normal', apercu: 'Texte courant', classe: 'text-[12px] font-normal' },
                { valeur: 'h2', label: 'Titre de section', apercu: 'Titre de section', classe: 'text-[13px] font-bold' },
                { valeur: 'h3', label: 'Sous-titre', apercu: 'Sous-titre', classe: 'text-[12px] font-semibold' },
              ].map(style => (
                <button
                  key={style.valeur}
                  type="button"
                  disabled={!pret}
                  onClick={() => appliquerStyle(style.valeur)}
                  title={`Appliquer le style ${style.label}`}
                  className={`mx-0.5 flex h-12 min-w-[112px] flex-col justify-center rounded-md border px-2 text-left transition-colors ${
                    styleActuel === style.valeur
                      ? 'border-brand bg-brand-soft text-brand'
                      : 'border-gray-200 bg-white text-gray-700 hover:border-brand/40'
                  } disabled:opacity-40`}
                >
                  <span className={`${style.classe} leading-tight`}>{style.apercu}</span>
                  <span className="mt-0.5 text-[9px] uppercase tracking-wide text-gray-400">{style.label}</span>
                </button>
              ))}
            </Groupe>
            <Separateur />
            {groupePolice}
            <Separateur />
            {groupeCouleurs}
          </>
        )}

        {onglet === 'revision' && (
          <>
            <Groupe label="Recherche">
              <BoutonOutil large titre="Rechercher et remplacer" actif={rechercheOuverte} onClick={() => setRechercheOuverte(v => !v)}>
                <Search className="h-3.5 w-3.5" /> Rechercher
              </BoutonOutil>
            </Groupe>
            <Separateur />
            <Groupe label="Contrôle">
              <BoutonOutil large titre="Analyse qualité du rapport" disabled={readOnly || isSigned} onClick={onAnalyse}>
                <Sparkles className="h-3.5 w-3.5" /> Qualité
              </BoutonOutil>
              <BoutonOutil large titre="Historique des versions" disabled={readOnly || isSigned} onClick={onShowVersions}>
                <Clock className="h-3.5 w-3.5" /> Versions
              </BoutonOutil>
            </Groupe>
          </>
        )}

        {onglet === 'copilote' && (
          <>
            <Groupe label="Rédaction assistée">
              <BoutonOutil
                large
                titre={sectionActiveTitre ? `Améliorer « ${sectionActiveTitre} » avec AERORISQ` : "Cliquez dans une section pour l'améliorer avec AERORISQ"}
                disabled={!pret || !sectionActiveTitre || isImproving}
                onClick={onAmeliorerSection}
              >
                {isImproving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                Améliorer la section
              </BoutonOutil>
              <BoutonOutil large titre="Ouvrir l’assistant AERORISQ" actif={chatOpen} disabled={readOnly || isSigned} onClick={onToggleChat}>
                <AerorisqMark className="h-3.5 w-3.5" /> Assistant AERORISQ
              </BoutonOutil>
              <BoutonOutil large titre="Régénérer le rapport avec AERORISQ" disabled={readOnly || isSigned} onClick={onRegenerate}>
                <RefreshCw className="h-3.5 w-3.5" /> Régénérer
              </BoutonOutil>
            </Groupe>
            <Separateur />
            <Groupe label="Voix">
              <BoutonOutil
                large
                titre={isDictating ? 'Arrêter la dictée' : 'Dicter le texte dans la section active'}
                disabled={readOnly || isSigned}
                onClick={onDictate}
              >
                {isDictating ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                {isDictating ? 'Arrêter' : 'Dicter'}
              </BoutonOutil>
            </Groupe>
            <Separateur />
            <Groupe label="Qualité">
              <BoutonOutil large titre="Analyse qualité du rapport" disabled={readOnly || isSigned} onClick={onAnalyse}>
                <Sparkles className="h-3.5 w-3.5" /> Qualité
              </BoutonOutil>
            </Groupe>
            {sectionActiveTitre && (
              <span className="ml-2 truncate text-[11px] text-muted-foreground">Section active : {sectionActiveTitre}</span>
            )}
          </>
        )}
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
            ? 'Cliquez dans une section pour la modifier avec le ruban.'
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
