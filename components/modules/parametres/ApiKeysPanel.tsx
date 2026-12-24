// components/modules/parametres/ApiKeysPanel.tsx
// Gestion des clés d'intégration (Groq, OpenRouter, Resend, Twilio).
// Déplacée du tableau de bord vers Paramètres > Intégrations & clés API :
// tâche technique sensible, hors pilotage quotidien.
// Sécurité : la valeur complète n'est jamais affichée ; le formulaire d'édition
// ne pré-remplit pas la clé existante ; les clés ne sont plus persistées en IDB.

'use client'

import { useState } from 'react'
import { createPortal } from 'react-dom'
import {
  KeyRound, Plus, PenSquare, Trash2, Eye, EyeOff, ShieldCheck,
} from 'lucide-react'
import { useAppStore, type ApiKey } from '@/lib/store'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { FormShell } from '@/components/ui/FormShell'
import { confirmDialog } from '@/lib/confirmDialog'

const focusClass = 'focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all'

const SELECT_STYLE = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat',
}

const SERVICES = [
  { value: 'groq', label: 'Groq (IA principale)', placeholder: 'gsk_...' },
  { value: 'openrouter', label: 'OpenRouter (IA fallback)', placeholder: 'sk-or-...' },
  { value: 'resend', label: 'Resend (emails)', placeholder: 're_...' },
  { value: 'twilio_account_sid', label: 'Twilio Account SID', placeholder: 'AC...' },
  { value: 'twilio_auth_token', label: 'Twilio Auth Token', placeholder: 'Token d’authentification' },
  { value: 'twilio_auth_sid', label: 'Twilio Auth SID', placeholder: 'SK...' },
  { value: 'twilio_phone', label: 'Twilio Phone Number', placeholder: '+221...' },
]

/** Masque la clé en ne laissant visibles que les 4 derniers caractères. */
function masquerCle(valeur: string): string {
  const propre = (valeur || '').trim()
  if (!propre) return '—'
  if (propre.length <= 4) return '••••••••'
  return `${'•'.repeat(8)}${propre.slice(-4)}`
}

export default function ApiKeysPanel() {
  const apiKeys = useAppStore(s => s.apiKeys)
  const addApiKey = useAppStore(s => s.addApiKey)
  const updateApiKey = useAppStore(s => s.updateApiKey)
  const deleteApiKey = useAppStore(s => s.deleteApiKey)

  const [showModal, setShowModal] = useState(false)
  const [editKey, setEditKey] = useState<ApiKey | null>(null)
  const [form, setForm] = useState({ service: 'groq', key_value: '', label: '', is_active: true })
  const [showKey, setShowKey] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const serviceCourant = SERVICES.find(s => s.value === form.service)
  const getServiceLabel = (s: string) => SERVICES.find(x => x.value === s)?.label || s

  const openAdd = () => {
    setEditKey(null)
    setForm({ service: 'groq', key_value: '', label: '', is_active: true })
    setShowKey(false)
    setError('')
    setShowModal(true)
  }

  const openEdit = (k: ApiKey) => {
    setEditKey(k)
    // Ne jamais réinjecter le secret existant dans le DOM : champ vide =
    // conserver la clé actuelle.
    setForm({ service: k.service, key_value: '', label: k.label || '', is_active: k.is_active })
    setShowKey(false)
    setError('')
    setShowModal(true)
  }

  const fermerModal = () => {
    if (saving) return
    setShowModal(false)
    setError('')
  }

  const handleSave = async () => {
    const valeurSaisie = form.key_value.trim()
    if (!editKey && !valeurSaisie) {
      setError('La clé API est requise.')
      return
    }
    if (editKey && !valeurSaisie && !editKey.key_value) {
      setError('La clé API est requise.')
      return
    }
    setError('')
    setSaving(true)
    try {
      if (editKey) {
        const patch: Partial<ApiKey> = {
          service: form.service,
          label: form.label.trim(),
          is_active: form.is_active,
        }
        if (valeurSaisie) patch.key_value = valeurSaisie
        await updateApiKey(editKey.id, patch)
      } else {
        await addApiKey({
          service: form.service,
          key_value: valeurSaisie,
          label: form.label.trim(),
          is_active: form.is_active,
          fallback_order: apiKeys.filter(k => k.service === form.service).length,
        })
      }
      setShowModal(false)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string, service: string) => {
    const ok = await confirmDialog({
      title: 'Supprimer la clé API',
      message: `Supprimer la clé « ${getServiceLabel(service)} » ? Les appels basculeront vers la clé suivante ou les variables d'environnement.`,
      confirmLabel: 'Supprimer',
      variant: 'danger',
    })
    if (ok) await deleteApiKey(id)
  }

  const columns: Column<ApiKey>[] = [
    {
      key: 'service',
      header: 'Service',
      render: (k) => (
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground">{getServiceLabel(k.service)}</p>
          {k.label && <p className="text-[11px] text-muted-foreground truncate">{k.label}</p>}
        </div>
      ),
    },
    {
      key: 'key_value',
      header: 'Clé',
      render: (k) => (
        <code className="text-[11px] font-mono bg-muted px-1.5 py-0.5 rounded" aria-label={`Clé masquée terminant par ${(k.key_value || '').slice(-4)}`}>
          {masquerCle(k.key_value)}
        </code>
      ),
    },
    {
      key: 'priorite',
      header: 'Priorité',
      render: (k) => (
        <span className={`badge text-[11px] ${k.fallback_order > 0 ? 'outline' : 'neutral'}`}>
          {k.fallback_order > 0 ? `Secours #${k.fallback_order}` : 'Principale'}
        </span>
      ),
    },
    {
      key: 'statut',
      header: 'Statut',
      render: (k) => (
        <span className={`badge ${k.is_active ? 'success' : 'neutral'}`}>
          {k.is_active ? 'Active' : 'Inactive'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      headerClassName: 'text-right',
      render: (k) => (
        <div className="flex justify-end gap-1">
          <button
            type="button"
            className="action-button"
            aria-label={`Modifier la clé ${getServiceLabel(k.service)}`}
            title="Modifier"
            onClick={() => openEdit(k)}
          >
            <PenSquare className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="action-button text-danger"
            aria-label={`Supprimer la clé ${getServiceLabel(k.service)}`}
            title="Supprimer"
            onClick={() => void handleDelete(k.id, k.service)}
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      ),
    },
  ]

  return (
    <>
      <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs text-foreground/80 mb-4">
        <ShieldCheck className="w-4 h-4 text-brand mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          Les clés sont enregistrées <strong className="text-foreground">côté serveur</strong> (accès administrateur
          uniquement via RLS) et ne sont plus conservées dans le stockage local du navigateur. En production,
          privilégiez les variables d’environnement du serveur et limitez le nombre de clés actives.
        </span>
      </p>

      <DataTable
        data={apiKeys}
        columns={columns}
        keyExtractor={(k) => k.id}
        emptyState={{
          icon: KeyRound,
          title: 'Aucune clé API enregistrée',
          description: 'Les variables d’environnement du serveur (.env.local) restent utilisées par défaut.',
        }}
        cardProps={{
          title: 'Clés API & intégrations',
          icon: <KeyRound className="h-5 w-5 text-brand" aria-hidden="true" />,
          badge: (
            <button type="button" className="btn btn-primary btn-sm gap-1" onClick={openAdd}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Ajouter une clé
            </button>
          ),
        }}
      />

      {showModal && typeof document !== 'undefined' && createPortal(
        <FormShell
          open={showModal}
          onClose={fermerModal}
          title={editKey ? 'Modifier la clé API' : 'Ajouter une clé API'}
          icon={KeyRound}
          size="md"
          footer={(
            <div className="flex gap-2">
              <button type="button" className="btn btn-secondary" onClick={fermerModal} disabled={saving}>Annuler</button>
              <button type="button" className="btn btn-primary" onClick={() => void handleSave()} disabled={saving}>
                {saving ? 'Enregistrement…' : editKey ? 'Enregistrer' : 'Ajouter'}
              </button>
            </div>
          )}
        >
          <div className="space-y-4">
            <div className="form-field">
              <label className="filter-label" htmlFor="api-key-service">Service</label>
              <select
                id="api-key-service"
                className={`form-select ${focusClass}`}
                style={SELECT_STYLE}
                value={form.service}
                onChange={e => setForm({ ...form, service: e.target.value })}
              >
                {SERVICES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>

            <div className="form-field">
              <label className="filter-label" htmlFor="api-key-value">
                Clé API {editKey ? '(laisser vide pour conserver l’actuelle)' : ''}
              </label>
              <div className="relative">
                <input
                  id="api-key-value"
                  type={showKey ? 'text' : 'password'}
                  className={`form-input ${focusClass} pr-10`}
                  value={form.key_value}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={!!error && !form.key_value.trim()}
                  aria-describedby={error ? 'api-key-error' : undefined}
                  onChange={e => { setForm({ ...form, key_value: e.target.value }); if (error) setError('') }}
                  placeholder={editKey
                    ? (editKey.key_value ? `Clé actuelle : ${masquerCle(editKey.key_value)}` : 'Nouvelle clé')
                    : serviceCourant?.placeholder || 'Clé API'}
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-muted-foreground hover:text-foreground focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] rounded-r"
                  aria-label={showKey ? 'Masquer la clé API' : 'Afficher la clé API'}
                  aria-pressed={showKey}
                  title={showKey ? 'Masquer' : 'Afficher'}
                  onClick={() => setShowKey(v => !v)}
                >
                  {showKey
                    ? <EyeOff className="w-4 h-4" aria-hidden="true" />
                    : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
              {error && <p id="api-key-error" role="alert" className="text-xs text-danger mt-1">{error}</p>}
            </div>

            <div className="form-field">
              <label className="filter-label" htmlFor="api-key-label">Libellé (optionnel)</label>
              <input
                id="api-key-label"
                className={`form-input ${focusClass}`}
                value={form.label}
                onChange={e => setForm({ ...form, label: e.target.value })}
                placeholder="ex : Clé principale Groq"
              />
            </div>

            <label className="form-checkbox cursor-pointer" htmlFor="api-key-active">
              <input
                id="api-key-active"
                type="checkbox"
                checked={form.is_active}
                onChange={e => setForm({ ...form, is_active: e.target.checked })}
              />
              <span className="text-sm">Clé active</span>
            </label>
          </div>
        </FormShell>,
        document.body,
      )}
    </>
  )
}
