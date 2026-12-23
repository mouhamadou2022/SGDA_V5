// components/modules/aerodromes/AerodromeDetailTabs.tsx
// Sections descriptives de la fiche aérodrome (« Détails complets »).
// Grammaire visuelle alignée sur les modales « Voir » des phases de
// certification : sections Bloc + champs étiquetés (dl/dt/dd), sans cartes.
// Les listes métier (surveillances, écarts, documents, historique) restent
// dans leurs modules dédiés — aucune duplication ici.

'use client';

import type { ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import {
  MapPin, Ruler, Phone, Mail, Shield, Radio, Navigation, Flame,
  Building2, Users, User,
} from 'lucide-react';
import type { HelistationData, TypeInstallation, MoyenCom } from '@/lib/types/helistation';
import { TYPE_INSTALLATION_LABELS, MOYEN_COM_LABELS } from '@/lib/types/helistation';
import type {
  Aerodrome, Utilisateur, CodeAcces, Certification, Homologation,
} from '@/lib/store';
import { AerodromeTypeEntiteBadge } from './aerodromeBadges';
import { formatDateCourte } from '@/lib/utils';

const MiniMap = dynamic(() => import('./LocationPicker'), {
  ssr: false,
  loading: () => (
    <div className="h-[210px] bg-brand-soft rounded-xl flex items-center justify-center animate-pulse">
      <MapPin className="h-8 w-8 text-brand" />
    </div>
  ),
});

function toDMS(lat: number, lon: number): string {
  const f = (v: number, isLat: boolean) => {
    const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = (((a - d) * 60 - m) * 60).toFixed(1);
    return `${d}°${m}'${s}"${isLat ? (v >= 0 ? 'N' : 'S') : (v >= 0 ? 'E' : 'W')}`;
  };
  return `${f(lat, true)} ${f(lon, false)}`;
}

function dateSure(value?: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function Bloc({ titre, icone, action, className = '', children }: {
  titre: string;
  icone?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`rounded-2xl border border-border bg-card p-4 ${className}`}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
          {icone}{titre}
        </h4>
        {action}
      </div>
      {children}
    </section>
  );
}

function Champ({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] uppercase tracking-wide text-foreground/50">{label}</dt>
      <dd className="text-sm text-foreground break-words mt-0.5">{children}</dd>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   IDENTITÉ & CONTACTS
   ───────────────────────────────────────────────────────────── */

export function OngletInfo({ aerodrome, personnelAerodrome, codesActifsAerodrome, afficherResponsablesInternes = false }: {
  aerodrome: Aerodrome;
  personnelAerodrome: Utilisateur[];
  codesActifsAerodrome: CodeAcces[];
  afficherResponsablesInternes?: boolean;
}) {
  const aExploitant = Boolean(aerodrome.exploitant_nom || aerodrome.exploitant_adresse || aerodrome.exploitant_telephone);
  const aContacts = Boolean(aerodrome.contacts && aerodrome.contacts.length > 0);
  const responsables = afficherResponsablesInternes && codesActifsAerodrome.length > 0
    ? codesActifsAerodrome.flatMap(code => {
        const items: { key: string; label: string; prenom?: string; nom?: string; badge: string }[] = [];
        if (code.dg_prenom || code.dg_nom) items.push({ key: `${code.id}-dg`, label: 'DG Exploitant', prenom: code.dg_prenom, nom: code.dg_nom, badge: 'badge danger' });
        if (code.focal_prenom || code.focal_nom) items.push({ key: `${code.id}-focal`, label: 'Point Focal', prenom: code.focal_prenom, nom: code.focal_nom, badge: 'badge primary' });
        if (code.staff_prenom || code.staff_nom) items.push({ key: `${code.id}-staff`, label: 'Personnel', prenom: code.staff_prenom, nom: code.staff_nom, badge: 'badge neutral' });
        return items;
      })
    : [];

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="grid gap-4 md:grid-cols-3">
        <Bloc titre="Informations générales" icone={<MapPin className="w-4 h-4 text-brand" />} className="md:col-span-2">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Champ label="Code OACI"><span className="code-oaci-badge">{aerodrome.code_oaci}</span></Champ>
            <Champ label="Type">{aerodrome.type === 'international' ? 'International' : 'National'}</Champ>
            <Champ label="Nature"><AerodromeTypeEntiteBadge typeEntite={aerodrome.type_entite} /></Champ>
            <Champ label="Région">{aerodrome.region || '—'}</Champ>
            <Champ label="Altitude">{aerodrome.altitude ?? '—'} m</Champ>
            <Champ label="Horaires">
              {aerodrome.horaires === 'h24' ? 'H24' : aerodrome.horaires === 'jour' ? 'Jour uniquement' : '—'}
            </Champ>
            <Champ label="Coordonnées">
              {typeof aerodrome.lat === 'number' && typeof aerodrome.lon === 'number' ? (
                <>
                  <span className="font-mono text-xs">{toDMS(aerodrome.lat, aerodrome.lon)}</span>
                  <span className="block text-xs text-foreground/55 font-mono">{aerodrome.lat.toFixed(4)}°, {aerodrome.lon.toFixed(4)}°</span>
                </>
              ) : '—'}
            </Champ>
            <Champ label="Dernière mise à jour">
              {dateSure(aerodrome.updated_at) ? format(dateSure(aerodrome.updated_at)!, 'dd MMM yyyy', { locale: fr }) : '—'}
            </Champ>
          </dl>
        </Bloc>

        <Bloc titre="Localisation" icone={<MapPin className="w-4 h-4 text-brand" />}>
          <div className="h-[210px] rounded-xl overflow-hidden border border-border">
            <MiniMap
              latitude={aerodrome.lat || 14.7167}
              longitude={aerodrome.lon || -17.4677}
              onPositionChange={() => {}}
            />
          </div>
        </Bloc>
      </div>

      {(aExploitant || aContacts) && (
        <div className={`grid gap-4 ${aExploitant && aContacts ? 'md:grid-cols-2' : ''}`}>
          {aExploitant && (
            <Bloc titre="Exploitant" icone={<Building2 className="w-4 h-4 text-brand" />}>
              <dl className="grid grid-cols-1 gap-3">
                {aerodrome.exploitant_nom && <Champ label="Nom">{aerodrome.exploitant_nom}</Champ>}
                {aerodrome.exploitant_adresse && (
                  <Champ label="Adresse">
                    <span className="inline-flex items-start gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-brand mt-0.5 shrink-0" />{aerodrome.exploitant_adresse}
                    </span>
                  </Champ>
                )}
                {aerodrome.exploitant_telephone && (
                  <Champ label="Téléphone">
                    <a href={`tel:${aerodrome.exploitant_telephone}`} className="inline-flex items-center gap-1.5 hover:text-brand">
                      <Phone className="h-3.5 w-3.5 text-brand" />{aerodrome.exploitant_telephone}
                    </a>
                  </Champ>
                )}
              </dl>
            </Bloc>
          )}

          {aContacts && (
            <Bloc titre="Contacts" icone={<Users className="w-4 h-4 text-brand" />}>
              <ul className="space-y-2">
                {aerodrome.contacts!.map((contact, index) => (
                  <li key={index} className="flex items-start gap-2.5 p-2.5 rounded-xl border border-border bg-background/60">
                    <div className="w-8 h-8 rounded-full bg-brand flex items-center justify-center text-brand-foreground text-[11px] font-bold shrink-0" aria-hidden="true">
                      {contact.nom.split(' ').filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground break-words">{contact.nom}</p>
                      {contact.poste && <p className="text-xs text-foreground/55">{contact.poste}</p>}
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground/65">
                        {contact.email && (
                          <a href={`mailto:${contact.email}`} className="inline-flex items-center gap-1 hover:text-brand">
                            <Mail className="h-3 w-3 shrink-0" /><span className="break-all">{contact.email}</span>
                          </a>
                        )}
                        {contact.telephone && (
                          <a href={`tel:${contact.telephone}`} className="inline-flex items-center gap-1 hover:text-brand">
                            <Phone className="h-3 w-3 shrink-0" />{contact.telephone}
                          </a>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </Bloc>
          )}
        </div>
      )}

      {(personnelAerodrome.length > 0 || responsables.length > 0) && (
        <div className={`grid gap-4 ${personnelAerodrome.length > 0 && responsables.length > 0 ? 'md:grid-cols-2' : ''}`}>
          {personnelAerodrome.length > 0 && (
            <Bloc
              titre="Personnel exploitant"
              icone={<Users className="w-4 h-4 text-brand" />}
              action={<span className="badge neutral text-[11px]">{personnelAerodrome.length}</span>}
            >
              <ul className="space-y-2">
                {personnelAerodrome.map(u => {
                  const roleLabel = u.role === 'dg_operator' ? 'DG Exploitant' : u.role === 'focal_operator' ? 'Point Focal' : 'Personnel'
                  return (
                    <li key={u.id} className="flex items-center gap-2.5 p-2.5 rounded-xl border border-border bg-background/60">
                      <div className="w-8 h-8 rounded-full bg-brand flex items-center justify-center text-brand-foreground text-[11px] font-bold shrink-0" aria-hidden="true">
                        {u.prenom?.[0]}{u.nom?.[0]}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground truncate">{u.prenom} {u.nom}</p>
                        {u.email && <p className="text-xs text-foreground/55 truncate">{u.email}</p>}
                      </div>
                      <span className="badge neutral text-[11px] shrink-0">{roleLabel}</span>
                    </li>
                  )
                })}
              </ul>
            </Bloc>
          )}

          {responsables.length > 0 && (
            <Bloc
              titre="Responsables avec accès"
              icone={<User className="w-4 h-4 text-brand" />}
              action={<span className="badge success text-[11px]">Codes actifs</span>}
            >
              <ul className="space-y-2">
                {responsables.map(item => (
                  <li key={item.key} className="flex items-center gap-2.5 p-2.5 rounded-xl border border-border bg-background/60">
                    <div className="w-8 h-8 rounded-full bg-success flex items-center justify-center text-success-foreground text-[11px] font-bold shrink-0" aria-hidden="true">
                      {item.prenom?.[0]}{item.nom?.[0]}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground truncate">{item.prenom} {item.nom}</p>
                    </div>
                    <span className={`${item.badge} text-[11px] shrink-0`}>{item.label}</span>
                  </li>
                ))}
              </ul>
            </Bloc>
          )}
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   TECHNIQUE & ÉQUIPEMENTS
   ───────────────────────────────────────────────────────────── */

export function OngletTechnique({ aerodrome }: { aerodrome: Aerodrome }) {
  const entite = aerodrome.type_entite || 'aerodrome';
  const piste = aerodrome.piste_principale && aerodrome.piste_principale.longueur > 0 ? aerodrome.piste_principale : null;

  return (
    <div className="space-y-4 animate-fade-in">
      {(entite === 'aerodrome' || entite === 'mixte') && (
        <Bloc titre="Piste principale" icone={<Ruler className="w-4 h-4 text-brand" />}>
          {piste ? (
            <dl className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-3">
              <Champ label="Longueur">{piste.longueur} m</Champ>
              <Champ label="Largeur">{piste.largeur} m</Champ>
              <Champ label="Orientation">{piste.orientation || '—'}</Champ>
              <Champ label="Revêtement">{piste.revetement || '—'}</Champ>
              <Champ label="PCR">{piste.pcr ?? '—'}</Champ>
              <Champ label="Code référence"><span className="badge neutral text-[11px]">{piste.code_reference || '—'}</span></Champ>
              {piste.avion_reference && <Champ label="Avion de référence">{piste.avion_reference}</Champ>}
              {piste.type_approche && (
                <Champ label="Type d'approche">
                  <span className="badge neutral capitalize">{piste.type_approche.replace('_', ' ')}</span>
                </Champ>
              )}
            </dl>
          ) : (
            <p className="text-sm text-foreground/55">Aucune donnée de piste renseignée.</p>
          )}
        </Bloc>
      )}

      {entite === 'mixte' && (
        <div className="flex items-center gap-3" aria-hidden="true">
          <div className="flex-1 h-px bg-border" />
          <span className="text-[11px] font-semibold text-foreground/50 uppercase tracking-wide px-1 flex items-center gap-1.5">
            <Navigation className="w-3 h-3" />FATO &amp; TLOF
          </span>
          <div className="flex-1 h-px bg-border" />
        </div>
      )}

      {(entite === 'helistation' || entite === 'mixte') && (() => {
        const h = (aerodrome as Aerodrome & { helistation?: HelistationData }).helistation;
        return (
          <div className="space-y-4">
            <Bloc titre="Identification FATO / TLOF" icone={<Navigation className="w-4 h-4 text-brand" />}>
              {h?.indicatif_rt || h?.identification || h?.marque_distinctive || h?.type_installation || h?.date_revision ? (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                  {h?.indicatif_rt && <Champ label="Indicatif R/T"><span className="font-mono">{h.indicatif_rt}</span></Champ>}
                  {h?.identification && <Champ label="Identification">{h.identification}</Champ>}
                  {h?.marque_distinctive && <Champ label="Marque distinctive">{h.marque_distinctive}</Champ>}
                  {h?.type_installation && (
                    <Champ label="Type d'installation">
                      {TYPE_INSTALLATION_LABELS[h.type_installation as TypeInstallation] || h.type_installation}
                    </Champ>
                  )}
                  {h?.date_revision && <Champ label="Date de révision">{formatDateCourte(h.date_revision)}</Champ>}
                </dl>
              ) : (
                <p className="text-sm text-foreground/55">Aucune donnée d&apos;identification renseignée.</p>
              )}
            </Bloc>

            <div className="grid gap-4 md:grid-cols-2">
              <Bloc titre="Caractéristiques physiques" icone={<Ruler className="w-4 h-4 text-brand" />}>
                {h && (h.valeur_d !== undefined || h.cap !== undefined || h.altitude_ft !== undefined || h.hauteur_maximale_ft !== undefined || h.hauteur_obstacle_ft !== undefined || h.mtom !== undefined) ? (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                    {h.valeur_d !== undefined && <Champ label="Valeur D (FATO)">{h.valeur_d} m</Champ>}
                    {h.cap !== undefined && <Champ label="Cap">{h.cap}°</Champ>}
                    {h.altitude_ft !== undefined && <Champ label="Altitude">{h.altitude_ft} ft</Champ>}
                    {h.hauteur_maximale_ft !== undefined && <Champ label="Hauteur maximale">{h.hauteur_maximale_ft} ft</Champ>}
                    {h.hauteur_obstacle_ft !== undefined && <Champ label="Obstacle le plus élevé">{h.hauteur_obstacle_ft} ft</Champ>}
                    {h.mtom !== undefined && <Champ label="MTOM">{h.mtom} t</Champ>}
                  </dl>
                ) : (
                  <p className="text-sm text-foreground/55">Aucune caractéristique physique renseignée.</p>
                )}
              </Bloc>

              <Bloc titre="Communications & équipements" icone={<Radio className="w-4 h-4 text-brand" />}>
                {h && (h.moyen_com || h.frequence_com || h.avitaillement !== undefined || h.gpu !== undefined || h.equipement_incendie) ? (
                  <div className="space-y-3">
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                      {h.moyen_com && (
                        <Champ label="Moyen COM">
                          {MOYEN_COM_LABELS[h.moyen_com as MoyenCom] || h.moyen_com}
                        </Champ>
                      )}
                      {h.frequence_com && <Champ label="Fréquence"><span className="font-mono">{h.frequence_com} MHz</span></Champ>}
                      <Champ label="Avitaillement">
                        <span className={`badge ${h.avitaillement ? 'success' : 'neutral'}`}>
                          {h.avitaillement ? 'Disponible' : 'Non disponible'}
                        </span>
                      </Champ>
                      <Champ label="GPU">
                        <span className={`badge ${h.gpu ? 'success' : 'neutral'}`}>
                          {h.gpu ? 'Disponible' : 'Non disponible'}
                        </span>
                      </Champ>
                    </dl>
                    {h.equipement_incendie && (
                      <div className="pt-3 border-t border-border/60">
                        <p className="text-[11px] uppercase tracking-wide text-foreground/50 flex items-center gap-1.5 mb-1">
                          <Flame className="h-3.5 w-3.5 text-danger" />Équipement incendie
                        </p>
                        <p className="text-sm text-foreground">{h.equipement_incendie}</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-foreground/55">Aucune donnée COM renseignée.</p>
                )}
              </Bloc>
            </div>
          </div>
        );
      })()}

      <Bloc titre="Aides visuelles & SSLIA" icone={<Shield className="w-4 h-4 text-brand" />}>
        <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
          <Champ label="Catégorie SSLIA">
            <span className="badge primary">Catégorie {aerodrome.categorie_sslia || '—'}</span>
          </Champ>
          <Champ label="Aides visuelles">
            {aerodrome.aides_visuelles && aerodrome.aides_visuelles.length > 0 ? (
              <span className="flex flex-wrap gap-1.5 mt-0.5">
                {aerodrome.aides_visuelles.map((aide, i) => (
                  <span key={i} className="badge neutral text-[11px]">{aide}</span>
                ))}
              </span>
            ) : 'Aucune'}
          </Champ>
        </dl>
      </Bloc>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   DOSSIER RÉGLEMENTAIRE (certification / homologation)
   ───────────────────────────────────────────────────────────── */

const STATUTS_DOSSIER: Record<string, { label: string; cls: string }> = {
  en_cours: { label: 'En cours', cls: 'badge warning' },
  certifie: { label: 'Certifié', cls: 'badge success' },
  homologue: { label: 'Homologué', cls: 'badge success' },
  suspendu: { label: 'Suspendu', cls: 'badge danger' },
  expire: { label: 'Expiré', cls: 'badge danger' },
};

export function OngletCertification({ aerodrome, certifications, homologations }: {
  aerodrome: Aerodrome;
  certifications: Certification[];
  homologations: Homologation[];
}) {
  const estCertification = aerodrome.type === 'international';
  const dossierLabel = estCertification ? 'Certification' : 'Homologation';
  const dossiers = estCertification
    ? (certifications || []).filter(c => c.aerodrome_id === aerodrome.id && c.statut_global !== 'archive')
    : (homologations || []).filter(h => h.aerodrome_id === aerodrome.id && h.statut_global !== 'archive');

  if (dossiers.length === 0) {
    return (
      <div className="space-y-4 animate-fade-in">
        <Bloc titre={`Dossier réglementaire — ${dossierLabel}`} icone={<Shield className="w-4 h-4 text-brand" />}>
          <div className="py-8 text-center text-foreground/55">
            <Shield className="h-9 w-9 mx-auto mb-2 opacity-30" />
            <p className="text-sm">Aucun dossier de {dossierLabel.toLowerCase()} enregistré pour cet aérodrome.</p>
          </div>
        </Bloc>
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-fade-in">
      {dossiers.map(dossier => {
        const statut = STATUTS_DOSSIER[dossier.statut_global] || { label: dossier.statut_global, cls: 'badge neutral' };
        const phasesTotal = estCertification ? 5 : 3;
        const numero = (dossier as { numero_cert?: string; numero_decision?: string }).numero_cert
          || (dossier as { numero_cert?: string; numero_decision?: string }).numero_decision;
        const typeDossier = (dossier as { type_certification?: string; type_homologation?: string }).type_certification
          || (dossier as { type_certification?: string; type_homologation?: string }).type_homologation;
        return (
          <Bloc
            key={dossier.id}
            titre={`Dossier réglementaire — ${dossier.reference}`}
            icone={<Shield className="w-4 h-4 text-brand" />}
            action={<span className={`${statut.cls} text-[11px]`}>{statut.label}</span>}
          >
            <dl className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-3">
              <Champ label="Nature">{dossierLabel}</Champ>
              <Champ label="Phase active">{dossier.phase_active ?? 1}/{phasesTotal}</Champ>
              <Champ label="Statut">{statut.label}</Champ>
              {typeDossier && (
                <Champ label="Type"><span className="capitalize">{typeDossier}</span></Champ>
              )}
              {numero && <Champ label={estCertification ? 'N° certificat' : 'N° décision'}><span className="font-mono text-xs">{numero}</span></Champ>}
              <Champ label="Date de délivrance">{dateSure(dossier.date_delivrance) ? formatDateCourte(dossier.date_delivrance!) : '—'}</Champ>
              <Champ label="Date d'expiration">{dateSure(dossier.date_expiration) ? formatDateCourte(dossier.date_expiration!) : '—'}</Champ>
            </dl>
          </Bloc>
        );
      })}
    </div>
  );
}
