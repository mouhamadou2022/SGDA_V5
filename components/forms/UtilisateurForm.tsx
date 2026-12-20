// components/forms/UtilisateurForm.tsx
'use client'
// ZÉRO @/components/ui/ import

import React, { useState, useEffect, useRef } from 'react'
import {
  Mail, Phone, Save, X, Camera,
  AlertCircle, CheckCircle2,
} from 'lucide-react'
import { useAppStore, type CompetenceDeclarative, declarativesVersCompetences } from '@/lib/store'
import { useFormProgress } from '@/hooks/useFormProgress'
import { FormProgressContext } from '@/components/ui/FormShell'
import { ROLES } from '@/lib/config'
import { SPECIALITES_INSPECTEUR } from '@/lib/domaines'

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all"
const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat',
}
const labelClass = "filter-label text-brand text-xs font-semibold uppercase tracking-wide"

interface UtilisateurFormProps {
  mode: 'creation' | 'modification'
  utilisateurId?: string
  onSuccess?: () => void
  onCancel?: () => void
  userRole: string
  activeTab?: string
  onTabChange?: (id: string) => void
  onProgressChange?: (n: number) => void
}

const STATUTS = [
  { id: 'actif',    label: 'Actif' },
  { id: 'inactif',  label: 'Inactif' },
  { id: 'suspendu', label: 'Suspendu' },
]

const ROLE_LABELS: Record<string, string> = {
  admin:          'Administrateur',
  inspector:      'Inspecteur',
  dg_anacim:      'DG ANACIM',
  dg_operator:    'DG Exploitant',
  focal_operator: 'Focal Exploitant',
  staff_operator: 'Staff Exploitant',
  guest:          'Invité',
}

const ROLE_EXPLOITANT = ['dg_operator', 'focal_operator', 'staff_operator']

export function UtilisateurForm({
  mode, utilisateurId, onSuccess, onCancel, userRole,
  activeTab: activeTabProp = 'informations', onTabChange, onProgressChange,
}: UtilisateurFormProps) {
  const utilisateurs = useAppStore(s => s.utilisateurs);
  const aerodromes = useAppStore(s => s.aerodromes);
  const addUtilisateur = useAppStore(s => s.addUtilisateur);
  const updateUtilisateur = useAppStore(s => s.updateUtilisateur);
  const updateInspecteur = useAppStore(s => s.updateInspecteur)
  const addNotification = useAppStore(s => s.addNotification)

  const [formData, setFormData] = useState({
    prenom: '',
    nom: '',
    matricule: '',
    email: '',
    telephone: '',
    role: 'guest' as string,
    mot_de_passe: '',
    confirmer_mot_de_passe: '',
    aerodrome_id: '',
    statut: 'actif',
    type_inspecteur: '',
    service: '',
    poste: '',
    superieur_id: '',
    notifications_email: true,
    notifications_sms: false,
    photo_url: '',
    competences: [] as CompetenceDeclarative[],
    specialites: [] as string[],
    notification_email: '',
  })

  const activeTab = activeTabProp
  const setActiveTab = (id: string) => onTabChange?.(id)

  const progress = useFormProgress(formData as Record<string, unknown>, [
    'prenom', 'nom', 'email', 'role',
  ])

  const onProgressRef = useRef(onProgressChange)
  onProgressRef.current = onProgressChange
  useEffect(() => { onProgressRef.current?.(progress) }, [progress])

  const setProgress = React.useContext(FormProgressContext)
  useEffect(() => { setProgress(progress) }, [progress, setProgress])

   const [errors, setErrors] = useState<Record<string, string>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const loadKeyRef = useRef(0)

  useEffect(() => {
    if (mode === 'modification' && utilisateurId) {
      const u = useAppStore.getState().getUtilisateur(utilisateurId)
      if (u) {
        loadKeyRef.current++
        setFormData({
          prenom: u.prenom || '',
          nom: u.nom || '',
          matricule: u.matricule || '',
          email: u.email || '',
          telephone: u.telephone || '',
          role: u.role || 'guest',
          mot_de_passe: '',
          confirmer_mot_de_passe: '',
          aerodrome_id: u.aerodrome_id || '',
          type_inspecteur: u.type_inspecteur || '',
          service: u.service || '',
          poste: u.poste || '',
          superieur_id: u.superieur_id || '',
          statut: u.statut || 'actif',
          notifications_email: u.notifications_email ?? true,
          notifications_sms: u.notifications_sms ?? false,
          photo_url: u.photo_url || '',
          competences: u.competences || [],
          specialites: u.specialites || [],
          notification_email: u.notification_email || '',
        })
      }
    }
  }, [mode, utilisateurId])

  const handlePhotoUpload = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const max = 400;
          let w = img.width, h = img.height;
          if (w > h) { if (w > max) { h *= max / w; w = max; } }
          else { if (h > max) { w *= max / h; h = max; } }
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(img, 0, 0, w, h);
          setFormData(prev => ({ ...prev, photo_url: canvas.toDataURL('image/jpeg', 0.7) }));
        };
        img.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    };
    input.click();
  };

  const validerFormulaire = (): boolean => {
    const newErrors: Record<string, string> = {}
    if (!formData.prenom.trim()) newErrors.prenom = "Le prénom est requis"
    if (!formData.nom.trim())    newErrors.nom    = "Le nom est requis"
    if (!formData.email.trim())  newErrors.email  = "L'email est requis"
    else if (!/\S+@\S+\.\S+/.test(formData.email)) newErrors.email = "L'email n'est pas valide"
    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validerFormulaire()) return
    setIsSubmitting(true)
    try {
      const domainesFromSpecialites = (specs: string[]) =>
        specs.flatMap(sp => {
          const found = SPECIALITES_INSPECTEUR.find(s => s.code === sp)
          return found ? found.domaines : []
        })

      const data = {
        prenom: formData.prenom,
        nom: formData.nom,
        matricule: formData.matricule || undefined,
        email: formData.email,
        telephone: formData.telephone || undefined,
        role: formData.role,
          ...(formData.role === 'inspector' && {
            type_inspecteur: formData.type_inspecteur,
            service: formData.service,
            poste: formData.poste || undefined,
            superieur_id: formData.superieur_id || undefined,
            specialites: formData.specialites,
            competences: formData.specialites.length > 0
              ? [...new Set(domainesFromSpecialites(formData.specialites))].map(d => ({ domaine: d, niveau: 3 }))
              : formData.competences,
          }),
        statut: formData.statut,
        notifications_email: formData.notifications_email,
        notifications_sms: formData.notifications_sms,
        notification_email: formData.notification_email || undefined,
        photo_url: formData.photo_url || undefined,
        aerodrome_id: formData.aerodrome_id || undefined,
      }
      // mot_de_passe/updated_at ne sont PAS des colonnes de la table
      // utilisateurs (mot de passe → uniquement l'API auth) : on les retire
      // avant l'upsert Supabase pour éviter l'erreur "column does not exist".
      const dbPayload = {
        prenom: data.prenom,
        nom: data.nom,
        matricule: data.matricule,
        email: data.email,
        telephone: data.telephone,
        role: data.role,
        ...(data.role === 'inspector' && {
          type_inspecteur: data.type_inspecteur,
          service: data.service,
          poste: data.poste,
          superieur_id: data.superieur_id,
          specialites: data.specialites,
          competences: data.competences,
        }),
        statut: data.statut,
        notifications_email: data.notifications_email,
        notifications_sms: data.notifications_sms,
        notification_email: data.notification_email,
        photo_url: data.photo_url,
        aerodrome_id: data.aerodrome_id,
      }
      // Sync photo, competences to linked inspecteur (specialites stocké sur utilisateurs uniquement)
      if (mode === 'modification') {
        const user = useAppStore.getState().getUtilisateur(utilisateurId!)
        if (user?.inspecteur_id) {
          const updates: Record<string, any> = {}
          if (formData.photo_url) updates.photo = formData.photo_url
          if (formData.competences.length) updates.competences = declarativesVersCompetences(user.inspecteur_id, formData.competences)
          if (Object.keys(updates).length) updateInspecteur(user.inspecteur_id, updates as any)
        }
      }

      if (mode === 'creation') {
        let authId: string | undefined
        let userId: string | undefined
        let temporaryPassword: string | undefined
        try {
          // API create-user : protégée admin + génération serveur d'un mot de
          // passe temporaire aléatoire (plus de mot de passe partagé en dur).
          const { authFetch } = await import('@/lib/api/authFetch')
          const res = await authFetch('/api/auth/create-user', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: formData.email,
              prenom: formData.prenom,
              nom: formData.nom,
              role: formData.role,
              aerodrome_id: formData.aerodrome_id || undefined,
              must_change_password: true,
            }),
          })
          const apiData = await res.json()
          if (res.ok) {
            authId = apiData.auth_id
            userId = apiData.user_id
            temporaryPassword = apiData.temporary_password
          } else {
            console.error('[UtilisateurForm] Erreur API create-user:', apiData.error)
            setErrors({ submit: apiData.error || 'Erreur création du compte' })
            setIsSubmitting(false)
            return
          }
        } catch (err) {
          console.error('[UtilisateurForm] Erreur création Auth:', err)
        }
        await addUtilisateur({
          ...dbPayload,
          // Id réel créé en base (via trigger) pour que suppression/sync matchent ;
          // sinon id local (mode hors-ligne).
          id: userId || crypto.randomUUID(),
          auth_id: authId,
          created_at: new Date().toISOString(),
          force_pwd_change: true,
        } as any)
        if (temporaryPassword) {
          addNotification({
            user_id: useAppStore.getState().user?.id || '',
            type: 'success',
            title: 'Compte créé — mot de passe temporaire',
            message: `${formData.prenom} ${formData.nom} : ${temporaryPassword} — à communiquer de façon sécurisée ; changement obligatoire à la première connexion.`,
            canal: 'in_app',
          })
        }
      } else {
        await updateUtilisateur(utilisateurId!, dbPayload as any)
      }
      onSuccess?.()
    } catch (error) {
      console.error('Erreur lors de la sauvegarde:', error)
      alert('Une erreur est survenue lors de la sauvegarde')
    } finally {
      setIsSubmitting(false)
    }
  }

  const isExploitantRole = ROLE_EXPLOITANT.includes(formData.role)
  const emailAuto = (formData.role !== 'guest' && !isExploitantRole && formData.prenom && formData.nom)
    ? `${formData.prenom.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '.')}.${formData.nom.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '.')}@anacim.sn`
    : ''

  useEffect(() => {
    if (emailAuto && !formData.email) setFormData(prev => ({ ...prev, email: emailAuto }))
  }, [emailAuto])

  return (
    <div className="form-container animate-fade-up" data-role={userRole} data-module="utilisateur-form">
      <form onSubmit={handleSubmit}>

        <div className="space-y-4">
          <p className="text-xs font-semibold text-brand uppercase tracking-wide pb-2 border-b border-border">Identité</p>
          <div className="form-grid grid-cols-2 gap-4">
            {[
              { id: 'prenom', label: 'Prénom', placeholder: 'Jean',   key: 'prenom' },
              { id: 'nom',    label: 'Nom',    placeholder: 'Dupont', key: 'nom' },
            ].map(f => (
              <div className="form-field" key={f.id}>
                <label htmlFor={f.id} className={labelClass}>{f.label} <span className="text-danger">*</span></label>
                <input aria-label={f.placeholder} id={f.id} value={(formData as any)[f.key]} onChange={e => setFormData({ ...formData, [f.key]: e.target.value })}
                  aria-invalid={errors[f.key] ? true : undefined}
                  aria-describedby={errors[f.key] ? `utilisateur-${f.key}-error` : undefined}
                  placeholder={f.placeholder} className={`form-input ${focusClass}${errors[f.key] ? ' border-danger' : ''}`} />
                {errors[f.key] && <p id={`utilisateur-${f.key}-error`} className="field-error"><AlertCircle className="w-3 h-3 inline mr-1" />{errors[f.key]}</p>}
              </div>
            ))}
          </div>

          <div className="form-field">
            <label className={labelClass}><Mail className="w-4 h-4 inline mr-1 text-brand" />Email</label>
            <input aria-label="Email" type="email" value={formData.email} readOnly
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? 'utilisateur-email-error' : undefined}
              className={`form-input ${focusClass} bg-brand-soft cursor-not-allowed`} />
            {formData.role !== 'guest' && !isExploitantRole && <p className="field-description">Email auto-généré d'après le prénom et le nom</p>}
            {(formData.role === 'guest' || isExploitantRole) && (
              <input aria-label="email@exemple.com" type="email" value={formData.email} onChange={e => setFormData({ ...formData, email: e.target.value })}
                aria-invalid={errors.email ? true : undefined}
                aria-describedby={errors.email ? 'utilisateur-email-error' : undefined}
                placeholder="email@exemple.com" className={`form-input ${focusClass} mt-2${errors.email ? ' border-danger' : ''}`} />
            )}
            {errors.email && <p id="utilisateur-email-error" className="field-error"><AlertCircle className="w-3 h-3 inline mr-1" />{errors.email}</p>}
          </div>

          <div className="form-field">
            <label htmlFor="telephone" className={labelClass}><Phone className="w-4 h-4 inline mr-1 text-brand" />Téléphone</label>
            <input aria-label="+221 77 123 45 67" id="telephone" value={formData.telephone} onChange={e => setFormData({ ...formData, telephone: e.target.value })} placeholder="+221 77 123 45 67" className={`form-input ${focusClass}`} />
          </div>

          <div className="form-field">
            <label htmlFor="matricule" className={labelClass}><span className="w-4 h-4 inline mr-1" />Matricule</label>
            <input aria-label="Ex: INS-001" id="matricule" value={formData.matricule} onChange={e => setFormData({ ...formData, matricule: e.target.value })} placeholder="Ex: INS-001" className={`form-input ${focusClass}`} />
          </div>
        </div>

        <div className="space-y-4 mt-6">
          <p className="text-xs font-semibold text-brand uppercase tracking-wide pb-2 border-b border-border">Photo passeport</p>
          <div className="flex items-center gap-4">
            <div className="w-20 h-20 rounded-full bg-brand flex items-center justify-center text-brand-foreground text-xl font-bold shrink-0 overflow-hidden">
              {formData.photo_url ? (
                <img src={formData.photo_url} alt="photo" className="w-full h-full object-cover" />
              ) : (
                formData.prenom?.[0]?.toUpperCase() || formData.nom?.[0]?.toUpperCase() || '?'
              )}
            </div>
            <div>
              <button type="button" onClick={handlePhotoUpload} className="btn btn-secondary gap-2 text-sm">
                <Camera className="w-4 h-4" />{formData.photo_url ? 'Changer la photo' : 'Ajouter une photo'}
              </button>
              {formData.photo_url && (
                <button type="button" onClick={() => setFormData(prev => ({ ...prev, photo_url: '' }))} className="btn btn-ghost text-danger text-sm ml-2">
                  <X className="w-4 h-4 inline mr-1" />Supprimer
                </button>
              )}
              <p className="text-xs text-muted-foreground mt-1">Format JPG/PNG. La photo sera redimensionnée à 400px max.</p>
            </div>
          </div>
        </div>

        <div className="space-y-4 mt-6">
          <p className="text-xs font-semibold text-brand uppercase tracking-wide pb-2 border-b border-border">Rôle et affectation</p>

          <div className="form-field">
            <label htmlFor="role" className={labelClass}>Rôle <span className="text-danger">*</span></label>
            <select id="role" value={formData.role} onChange={e => setFormData({ ...formData, role: e.target.value })}
              className={`form-select ${focusClass}`} style={selectStyle}>
              {ROLES.map(role => <option key={role} value={role}>{ROLE_LABELS[role] || role}</option>)}
            </select>
          </div>

          {formData.role === 'inspector' && (
            <div className="grid grid-cols-2 gap-4 p-3 bg-brand-soft rounded-lg">
              <div className="form-field">
                <label className={labelClass}>Type d'inspecteur</label>
                <select aria-label="Type d'inspecteur" value={formData.type_inspecteur || ''} onChange={e => setFormData({ ...formData, type_inspecteur: e.target.value })}
                  className={`form-select ${focusClass}${errors.type_inspecteur ? ' border-danger' : ''}`} style={selectStyle}>
                  <option value="">Sélectionner</option>
                  <option value="cadre_technique">Cadre Technique</option>
                  <option value="inspecteur_stagiaire">Inspecteur Stagiaire</option>
                  <option value="inspecteur_titulaire">Inspecteur Titulaire</option>
                  <option value="inspecteur_principal">Inspecteur Principal</option>
                </select>
              </div>
              <div className="form-field">
                <label className={labelClass}>Service</label>
                <select aria-label="Service" value={formData.service || ''} onChange={e => setFormData({ ...formData, service: e.target.value })}
                  className={`form-select ${focusClass}`} style={selectStyle}>
                  <option value="">Sélectionner</option>
                  <option value="normes_aerodromes">Normes des Aérodromes</option>
                  <option value="securite_aerodromes">Sécurité des Aérodromes</option>
                </select>
              </div>
              <div className="form-field">
                <label className={labelClass}>Poste hiérarchique</label>
                <select aria-label="Poste hiérarchique" value={formData.poste || ''} onChange={e => setFormData({ ...formData, poste: e.target.value })}
                  className={`form-select ${focusClass}`} style={selectStyle}>
                  <option value="">Sans poste</option>
                  {['inspecteur','chef_ssa','chef_sna','chef_dnsa'].map(p => (
                    <option key={p} value={p}>{p.replace('_',' ').replace(/\b\w/g, l => l.toUpperCase())}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label className={labelClass}>Supérieur hiérarchique</label>
                <select aria-label="Supérieur hiérarchique" value={formData.superieur_id || ''} onChange={e => setFormData({ ...formData, superieur_id: e.target.value })}
                  className={`form-select ${focusClass}`} style={selectStyle}>
                  <option value="">Aucun</option>
                  {utilisateurs.filter(u => ['chef_ssa','chef_sna','chef_dnsa','admin'].includes(u.poste || '')).map(c => (
                    <option key={c.id} value={c.id}>{c.prenom} {c.nom} ({c.poste})</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {formData.role === 'inspector' && (
            <div className="form-field">
              <label className={labelClass}>Spécialité(s) métier <span className="text-danger">*</span></label>
              <div className="grid grid-cols-2 gap-2 mt-1">
                {SPECIALITES_INSPECTEUR.map(sp => {
                  const selected = formData.specialites.includes(sp.code)
                  return (
                    <label key={sp.code} className={`flex items-center gap-2 p-3 rounded-lg border cursor-pointer text-xs transition-all ${selected ? 'border-brand bg-brand-soft text-brand font-semibold' : 'border-border hover:border-brand'}`}>
                      <input type="checkbox" checked={selected} onChange={() => {
                        setFormData(prev => ({
                          ...prev,
                          specialites: selected
                            ? prev.specialites.filter(s => s !== sp.code)
                            : [...prev.specialites, sp.code],
                        }))
                      }} className="sr-only" />
                      {selected ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <div className="w-5 h-5 rounded-full border-2 border-muted-foreground shrink-0" />}
                      <div>
                        <div className="font-medium">{sp.label}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">Audite : {sp.domaines.join(', ')}</div>
                      </div>
                    </label>
                  )
                })}
              </div>
              {formData.specialites.length === 0 && (
                <p className="text-xs text-muted-foreground mt-1">Sélectionnez au moins une spécialité pour que l'inspecteur soit ciblé dans les affectations.</p>
              )}
            </div>
          )}

          {ROLE_EXPLOITANT.includes(formData.role) && (
            <div className="form-field">
              <label className={labelClass}>Aérodrome rattaché <span className="text-danger">*</span></label>
              <select aria-label="Aérodrome rattaché" value={formData.aerodrome_id} onChange={e => setFormData({ ...formData, aerodrome_id: e.target.value })}
                className={`form-select ${focusClass}${!formData.aerodrome_id ? ' border-warning' : ''}`} style={selectStyle}>
                <option value="">Sélectionner un aérodrome</option>
                {aerodromes.filter(a => !a.deleted_at).map(a => (
                  <option key={a.id} value={a.id}>{a.nom} ({a.code_oaci})</option>
                ))}
              </select>
              {!formData.aerodrome_id && <p className="text-xs text-warning mt-1">L'exploitant doit être rattaché à un aérodrome pour recevoir les notifications.</p>}
            </div>
          )}

          <div className="form-field">
            <label htmlFor="statut" className={labelClass}>Statut</label>
            <select id="statut" value={formData.statut} onChange={e => setFormData({ ...formData, statut: e.target.value })}
              className={`form-select ${focusClass}`} style={selectStyle}>
              {STATUTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
        </div>

        {/* Mot de passe par défaut */}
        <div className="space-y-4 mt-6">
          <p className="text-xs font-semibold text-brand uppercase tracking-wide pb-2 border-b border-border">Mot de passe</p>
          <div className="p-4 bg-brand-soft rounded-xl">
            <p className="text-sm">Un mot de passe temporaire aléatoire sera généré à la création et affiché à l&apos;administrateur.</p>
            <p className="text-xs text-muted-foreground mt-1">L&apos;utilisateur devra le changer à sa première connexion.</p>
          </div>
        </div>

        <div className="space-y-4 mt-6">
          <p className="text-xs font-semibold text-brand uppercase tracking-wide pb-2 border-b border-border">Notifications</p>
          {[
            { icon: Mail, key: 'notifications_email', title: 'Notifications par email', desc: 'Recevoir les alertes par email' },
            { icon: Phone, key: 'notifications_sms', title: 'Notifications par SMS', desc: 'Recevoir les alertes urgentes par SMS' },
          ].map(item => {
            const ItemIcon = item.icon
            return (
              <div key={item.key} className="flex items-center justify-between p-3 bg-brand-soft rounded-lg">
                <div className="flex items-center gap-2">
                  <ItemIcon className="w-4 h-4 text-brand" />
                  <div><p className="font-medium text-sm">{item.title}</p><p className="text-xs text-muted-foreground">{item.desc}</p></div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" checked={(formData as any)[item.key]} onChange={e => setFormData({ ...formData, [item.key]: e.target.checked })} className="sr-only peer" />
                  <div className="w-11 h-6 bg-border peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-brand" />
                </label>
              </div>
            )
          })}
          {formData.notifications_sms && !formData.telephone && (
            <div className="p-2 bg-warning/10 rounded-lg flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-warning" /><span className="text-sm text-warning">Ajoutez un numéro de téléphone pour recevoir les SMS</span>
            </div>
          )}
          {ROLE_EXPLOITANT.includes(formData.role) && (
            <div className="form-field mt-4">
              <label className={labelClass}>Email de notification <span className="text-xs text-muted-foreground">(optionnel)</span></label>
              <input aria-label="notification@exemple.com" type="email" value={formData.notification_email} onChange={e => setFormData({ ...formData, notification_email: e.target.value })}
                placeholder="notification@exemple.com"
                className={`form-input ${focusClass}`} />
              <p className="text-xs text-muted-foreground mt-1">Cet email sera utilisé pour les notifications de surveillance. Par défaut, l'email principal est utilisé.</p>
            </div>
          )}
        </div>

        {/* Boutons d'action */}
        <div className="form-actions">
          <button type="button" onClick={onCancel} disabled={isSubmitting} className="btn btn-secondary"><X className="w-4 h-4 mr-2 inline" />Annuler</button>
          <button type="submit" disabled={isSubmitting} className="btn btn-primary min-w-[140px]">
            {isSubmitting ? <><div className="spinner spinner-sm mr-2 inline-block" />Sauvegarde...</>
            : <><Save className="w-4 h-4 mr-2 inline" />{mode === 'creation' ? "Créer l'utilisateur" : 'Enregistrer'}</>}
          </button>
        </div>
      </form>
    </div>
  )
}


