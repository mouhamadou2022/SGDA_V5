'use client'

import { useEffect, useMemo, useRef } from 'react'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import { Trash2 } from 'lucide-react'
import { creerExtensionsRapport } from './extensionsRapport'

export interface SectionEditeurRicheProps {
  titre: string
  contenu: string
  editable: boolean
  onContenuChange: (html: string) => void
  onFocusEditeur?: (editeur: Editor, cle: string) => void
  onDetruireEditeur?: (editeur: Editor) => void
  cle: string
  sansTitre?: boolean
  onTitreChange?: (titre: string) => void
  onSupprimer?: () => void
}

/** Titre de section modifiable en place, comme un style Word. */
export function TitreSectionEditable({
  valeur,
  onChange,
  editable,
  placeholder = 'Titre de la section',
  onSupprimer,
  ariaLabel,
}: {
  valeur: string
  onChange?: (valeur: string) => void
  editable: boolean
  placeholder?: string
  onSupprimer?: () => void
  ariaLabel?: string
}) {
  if (!editable || !onChange) {
    return <h2 className="rapport-heading">{valeur}</h2>
  }
  return (
    <div className="rapport-titre-ligne">
      <input
        type="text"
        value={valeur}
        onChange={(e) => onChange(e.target.value)}
        className="rapport-titre-champ"
        aria-label={ariaLabel || `Titre de la section ${valeur || placeholder}`}
        placeholder={placeholder}
      />
      {onSupprimer && (
        <button
          type="button"
          onClick={onSupprimer}
          className="rapport-section-supprimer"
          title="Supprimer cette section"
          aria-label={`Supprimer la section ${valeur || placeholder}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

function EditeurActif({
  contenu,
  onContenuChange,
  onFocusEditeur,
  onDetruireEditeur,
  cle,
}: {
  contenu: string
  onContenuChange: (html: string) => void
  onFocusEditeur?: (editeur: Editor, cle: string) => void
  onDetruireEditeur?: (editeur: Editor) => void
  cle: string
}) {
  const onChangeRef = useRef(onContenuChange)
  const onFocusRef = useRef(onFocusEditeur)
  const onDestroyRef = useRef(onDetruireEditeur)
  onChangeRef.current = onContenuChange
  onFocusRef.current = onFocusEditeur
  onDestroyRef.current = onDetruireEditeur

  const extensions = useMemo(() => creerExtensionsRapport(), [])

  const editeur = useEditor({
    extensions,
    content: contenu || '',
    editable: true,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: 'rapport-editeur-prosemirror',
        spellcheck: 'true',
        lang: 'fr',
        'aria-label': 'Contenu de la section',
      },
    },
    onUpdate: ({ editor }) => {
      onChangeRef.current(editor.isEmpty ? '' : editor.getHTML())
    },
    onFocus: ({ editor }) => {
      onFocusRef.current?.(editor, cle)
    },
  })

  // Synchronise le contenu lorsque l'état parent change (IA, version restaurée,
  // recherche/remplacement) sans perturber la saisie en cours.
  useEffect(() => {
    if (!editeur || editeur.isDestroyed) return
    const actuel = editeur.isEmpty ? '' : editeur.getHTML()
    if ((contenu || '') !== actuel) {
      editeur.commands.setContent(contenu || '', { emitUpdate: false })
    }
  }, [contenu, editeur])

  useEffect(() => {
    return () => {
      if (editeur && !editeur.isDestroyed) onDestroyRef.current?.(editeur)
    }
  }, [editeur])

  if (!editeur) {
    return <div className="rapport-editeur-riche rapport-editeur-chargement" aria-hidden="true" />
  }

  return (
    <div className="rapport-editeur-riche">
      <EditorContent editor={editeur} />
    </div>
  )
}

export function SectionEditeurRiche({
  titre,
  contenu,
  editable,
  onContenuChange,
  onFocusEditeur,
  onDetruireEditeur,
  cle,
  sansTitre = false,
  onTitreChange,
  onSupprimer,
}: SectionEditeurRicheProps) {
  if (!editable) {
    return (
      <div className="rapport-section">
        {!sansTitre && <h2 className="rapport-heading">{titre}</h2>}
        <div
          className="rapport-editeur-riche rapport-lecture"
          dangerouslySetInnerHTML={{ __html: contenu || '<em>Non renseigné</em>' }}
        />
      </div>
    )
  }

  return (
    <div className="rapport-section">
      {!sansTitre && (
        <TitreSectionEditable
          valeur={titre}
          onChange={onTitreChange}
          editable={editable}
          onSupprimer={onSupprimer}
        />
      )}
      {sansTitre && onSupprimer && (
        <div className="rapport-titre-ligne rapport-titre-ligne-sans-titre">
          <button
            type="button"
            onClick={onSupprimer}
            className="rapport-section-supprimer ml-auto"
            title="Supprimer cette section"
            aria-label={`Supprimer la section ${titre || 'sans titre'}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      <EditeurActif
        contenu={contenu}
        onContenuChange={onContenuChange}
        onFocusEditeur={onFocusEditeur}
        onDetruireEditeur={onDetruireEditeur}
        cle={cle}
      />
    </div>
  )
}
